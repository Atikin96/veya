package com.veya.nutrition.application;

import com.veya.integration.food.FoodProvider;
import com.veya.integration.food.FoodProvider.ProviderFood;
import com.veya.integration.food.FoodProvider.ProviderRateLimitedException;
import com.veya.integration.food.FoodProvider.ProviderTimeoutException;
import com.veya.integration.food.FoodProvider.ProviderUnavailableException;
import com.veya.nutrition.infrastructure.CatalogRepository;
import com.veya.nutrition.infrastructure.CatalogRepository.FoodRow;
import com.veya.shared.web.ApiException;
import com.veya.shared.web.ErrorCode;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * US-05 / US-31 food search with the provider fallback of the contract (AQ-7 PROPOSED, R1). The local catalogue is
 * always searched; the external provider only when the client asks for it ({@code external = true}), so typing in the
 * search field never sends one provider request per keystroke.
 * <ul>
 *     <li>provider not configured: local results, {@code providerStatus = DISABLED};</li>
 *     <li>provider not requested: local results, {@code providerStatus = NOT_REQUESTED};</li>
 *     <li>provider answers (or the same query was answered within the cache TTL): its normalized products are cached
 *     in the local catalogue (source PROVIDER, unique per barcode, so they get a stable foodId) and returned after the
 *     local matches, {@code providerStatus = OK};</li>
 *     <li>provider fails, times out or is rate-limited but local matches exist: 200 with
 *     {@code providerStatus = UNAVAILABLE};</li>
 *     <li>no local matches: 502 PROVIDER_UNAVAILABLE / 504 PROVIDER_TIMEOUT with {@code manualEntryAllowed = true}.</li>
 * </ul>
 */
@Service
public class FoodSearchService {

    private static final Logger log = LoggerFactory.getLogger(FoodSearchService.class);

    public record Result(String providerStatus, List<FoodRow> items, String attribution) {}

    private record CachedAnswer(Instant fetchedAt, List<FoodRow> foods) {}

    private final CatalogRepository catalog;
    private final FoodProvider provider;
    private final Duration cacheTtl;
    private final int cacheSize;
    private final Clock clock;
    /** Provider answers per normalized query and limit, least recently used first (bounded). */
    private final Map<String, CachedAnswer> answers = new LinkedHashMap<>(16, 0.75f, true);

    @Autowired
    public FoodSearchService(
            CatalogRepository catalog,
            FoodProvider provider,
            @Value("${veya.food-provider.cache-ttl:PT24H}") Duration cacheTtl,
            @Value("${veya.food-provider.cache-size:500}") int cacheSize) {
        this(catalog, provider, cacheTtl, cacheSize, Clock.systemUTC());
    }

    FoodSearchService(CatalogRepository catalog, FoodProvider provider, Duration cacheTtl, int cacheSize, Clock clock) {
        this.catalog = catalog;
        this.provider = provider;
        this.cacheTtl = cacheTtl;
        this.cacheSize = cacheSize;
        this.clock = clock;
    }

    @Transactional
    public Result search(String text, int limit, boolean external) {
        List<FoodRow> local = catalog.searchFoods(text, limit);
        if (!provider.enabled()) {
            return new Result("DISABLED", local, provider.attribution());
        }
        if (!external) {
            return new Result("NOT_REQUESTED", local, provider.attribution());
        }
        try {
            return new Result("OK", merge(local, providerFoods(text, limit), limit), provider.attribution());
        } catch (ProviderTimeoutException ex) {
            log.warn("Food provider timed out; local results={}", local.size());
            if (local.isEmpty()) {
                throw providerError(
                        ErrorCode.PROVIDER_TIMEOUT,
                        "The food provider did not answer in time. Retry or enter the food manually.");
            }
        } catch (ProviderRateLimitedException ex) {
            log.warn(
                    "Food provider rate limit ({}), retry after {} s",
                    ex.getMessage(),
                    ex.retryAfter().toSeconds());
            if (local.isEmpty()) {
                throw providerError(
                        ErrorCode.PROVIDER_UNAVAILABLE,
                        "The food provider is busy. Try again in a minute or enter the food manually.");
            }
        } catch (ProviderUnavailableException ex) {
            log.warn("Food provider unavailable ({}); local results={}", ex.getMessage(), local.size());
            if (local.isEmpty()) {
                throw providerError(
                        ErrorCode.PROVIDER_UNAVAILABLE,
                        "The food provider is not available. You can enter the food manually.");
            }
        }
        return new Result("UNAVAILABLE", local, provider.attribution());
    }

    /** The provider's products for this query, from the TTL cache or a new provider request (cached in the DB). */
    private List<FoodRow> providerFoods(String text, int limit) {
        String key = text.toLowerCase(Locale.ROOT) + '\u0000' + limit;
        Instant now = clock.instant();
        synchronized (answers) {
            CachedAnswer hit = answers.get(key);
            if (hit != null && hit.fetchedAt().plus(cacheTtl).isAfter(now)) {
                return hit.foods();
            }
        }
        List<FoodRow> rows = new ArrayList<>();
        for (ProviderFood food : provider.search(text, limit)) {
            rows.add(catalog.cacheProviderFood(food));
        }
        List<FoodRow> foods = List.copyOf(rows);
        synchronized (answers) {
            answers.put(key, new CachedAnswer(now, foods));
            while (answers.size() > cacheSize) {
                answers.remove(answers.keySet().iterator().next());
            }
        }
        return foods;
    }

    private static List<FoodRow> merge(List<FoodRow> local, List<FoodRow> fromProvider, int limit) {
        Map<Long, FoodRow> merged = new LinkedHashMap<>();
        local.forEach(f -> merged.put(f.foodId(), f));
        fromProvider.forEach(f -> merged.putIfAbsent(f.foodId(), f));
        return merged.values().stream().limit(limit).toList();
    }

    private static ApiException providerError(ErrorCode code, String detail) {
        return new ApiException(code, detail, List.of(), Map.of("manualEntryAllowed", true));
    }
}
