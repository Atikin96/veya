package com.veya.integration.food;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Open Food Facts adapter (public API, no key). Database licence ODbL, contents DbCL; product images are not used.
 * Disabled by default ({@code VEYA_FOOD_PROVIDER_ENABLED=false}): the BA names no specific provider, so enabling it is
 * a deployment decision (AQ-7).
 *
 * <p>Usage rules of the provider that this adapter enforces:
 * <ul>
 *     <li>full-text search uses {@code /cgi/search.pl} (the v2 search API only filters by tags); OFF allows
 *     10 search requests per minute per IP, so the adapter sends at most {@code max-requests-per-minute} (default 8)
 *     and never one per keystroke - the client asks for provider results explicitly;</li>
 *     <li>HTTP 429/503 means "slow down": no request is sent until {@code Retry-After} (default 60 s, at most 10 min)
 *     has passed;</li>
 *     <li>a User-Agent {@code AppName/Version (contact)}; the contact is configuration
 *     ({@code VEYA_FOOD_PROVIDER_CONTACT}), never a personal default.</li>
 * </ul>
 *
 * <p>Normalization (per 100 g, one decimal): energy from {@code energy-kcal}, otherwise kJ ({@code energy-kj} or
 * {@code energy}) / 4.184; each value from {@code <nutrient>_100g}, otherwise {@code <nutrient>_serving} scaled by the
 * serving size when that size is given in grams. Values may be numbers or numeric strings. A product missing any of
 * the four values, or with implausible values (kcal over 900, a macro over 100 g, macros over 100 g in sum, negative),
 * is skipped - nothing is replaced by zero. Duplicate barcodes in one answer are returned once.
 */
@Component
public class OpenFoodFactsProvider implements FoodProvider {

    static final String APP = "VEYA/1.0";
    private static final String FIELDS =
            "code,product_name,product_name_en,brands,nutriments,serving_quantity,serving_quantity_unit,serving_size";
    private static final BigDecimal KJ_PER_KCAL = new BigDecimal("4.184");
    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);
    private static final Duration WINDOW = Duration.ofMinutes(1);
    private static final Duration DEFAULT_BACKOFF = Duration.ofSeconds(60);
    private static final Duration MAX_BACKOFF = Duration.ofMinutes(10);
    private static final Pattern GRAMS =
            Pattern.compile("^\\s*(\\d+(?:[.,]\\d+)?)\\s*g\\s*$", Pattern.CASE_INSENSITIVE);

    private final boolean enabled;
    private final URI baseUrl;
    private final Duration timeout;
    private final String userAgent;
    private final int maxRequestsPerMinute;
    private final Clock clock;
    private final HttpClient http;
    private final JsonMapper json = JsonMapper.builder().build();

    private final Deque<Instant> sent = new ArrayDeque<>();
    private Instant blockedUntil = Instant.MIN;

    @Autowired
    public OpenFoodFactsProvider(
            @Value("${veya.food-provider.enabled:false}") boolean enabled,
            @Value("${veya.food-provider.base-url:https://world.openfoodfacts.org}") String baseUrl,
            @Value("${veya.food-provider.timeout:PT2S}") Duration timeout,
            @Value("${veya.food-provider.contact:}") String contact,
            @Value("${veya.food-provider.max-requests-per-minute:8}") int maxRequestsPerMinute) {
        this(enabled, baseUrl, timeout, contact, maxRequestsPerMinute, Clock.systemUTC());
    }

    OpenFoodFactsProvider(
            boolean enabled, String baseUrl, Duration timeout, String contact, int maxRequestsPerMinute, Clock clock) {
        if (maxRequestsPerMinute < 1) {
            throw new IllegalArgumentException("veya.food-provider.max-requests-per-minute must be at least 1");
        }
        this.enabled = enabled;
        this.baseUrl = URI.create(baseUrl.endsWith("/") ? baseUrl : baseUrl + "/");
        this.timeout = timeout;
        this.userAgent = userAgent(contact);
        this.maxRequestsPerMinute = maxRequestsPerMinute;
        this.clock = clock;
        this.http = HttpClient.newBuilder()
                .connectTimeout(timeout)
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    static String userAgent(String contact) {
        String c = contact == null ? "" : contact.replaceAll("[\\r\\n()]", "").trim();
        return c.isEmpty() ? APP : APP + " (" + c + ")";
    }

    String userAgent() {
        return userAgent;
    }

    @Override
    public boolean enabled() {
        return enabled;
    }

    @Override
    public String attribution() {
        return "Open Food Facts (openfoodfacts.org), ODbL";
    }

    @Override
    public List<ProviderFood> search(String text, int limit) {
        acquire();
        int pageSize = Math.min(50, Math.max(limit, 20)); // some products are skipped as incomplete
        URI uri = baseUrl.resolve("cgi/search.pl?search_simple=1&action=process&json=1&page_size=" + pageSize
                + "&fields=" + FIELDS + "&search_terms=" + URLEncoder.encode(text, StandardCharsets.UTF_8));
        HttpRequest request = HttpRequest.newBuilder(uri)
                .timeout(timeout)
                .header("User-Agent", userAgent)
                .header("Accept", "application/json")
                .GET()
                .build();
        HttpResponse<String> response;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofString());
        } catch (HttpTimeoutException ex) {
            throw new ProviderTimeoutException("Food provider timed out", ex);
        } catch (IOException ex) {
            throw new ProviderUnavailableException("Food provider is not reachable", ex);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new ProviderUnavailableException("Interrupted", ex);
        }
        int status = response.statusCode();
        if (status == 429 || status == 503) {
            Duration wait = retryAfter(response.headers().firstValue("Retry-After"));
            synchronized (sent) {
                blockedUntil = clock.instant().plus(wait);
            }
            throw new ProviderRateLimitedException("Food provider asked to slow down (" + status + ")", wait);
        }
        if (status != 200) {
            throw new ProviderUnavailableException("Food provider answered " + status, null);
        }
        try {
            return parse(json.readTree(response.body()), limit);
        } catch (RuntimeException ex) {
            throw new ProviderUnavailableException("Food provider returned an invalid document", ex);
        }
    }

    /** Takes one request from the per-minute budget, or refuses while the provider's back-off lasts. */
    private void acquire() {
        synchronized (sent) {
            Instant now = clock.instant();
            if (now.isBefore(blockedUntil)) {
                throw new ProviderRateLimitedException(
                        "Food provider back-off in progress", Duration.between(now, blockedUntil));
            }
            while (!sent.isEmpty() && !sent.peekFirst().isAfter(now.minus(WINDOW))) {
                sent.removeFirst();
            }
            if (sent.size() >= maxRequestsPerMinute) {
                throw new ProviderRateLimitedException(
                        "Food provider request budget used up",
                        Duration.between(now, sent.peekFirst().plus(WINDOW)));
            }
            sent.addLast(now);
        }
    }

    static Duration retryAfter(Optional<String> header) {
        try {
            long seconds = Long.parseLong(header.orElse("").trim());
            if (seconds < 1) {
                return DEFAULT_BACKOFF;
            }
            Duration d = Duration.ofSeconds(seconds);
            return d.compareTo(MAX_BACKOFF) > 0 ? MAX_BACKOFF : d;
        } catch (NumberFormatException ex) {
            return DEFAULT_BACKOFF; // absent or an HTTP date
        }
    }

    static List<ProviderFood> parse(JsonNode root, int limit) {
        List<ProviderFood> foods = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (JsonNode product : root.path("products")) {
            JsonNode rawCode = product.path("code");
            String code = rawCode.isNumber() ? rawCode.asString() : text(product, "code");
            if (code.isEmpty() || code.length() > 100 || !seen.add(code)) {
                continue;
            }
            normalize(code, product).ifPresent(foods::add);
            if (foods.size() == limit) {
                break;
            }
        }
        return foods;
    }

    static Optional<ProviderFood> normalize(String code, JsonNode product) {
        String name = text(product, "product_name");
        if (name.isEmpty()) {
            name = text(product, "product_name_en");
        }
        if (name.isEmpty()) {
            return Optional.empty();
        }
        String brand = firstBrand(text(product, "brands"));
        if (!brand.isEmpty() && !name.toLowerCase(Locale.ROOT).contains(brand.toLowerCase(Locale.ROOT))) {
            name = name + " (" + brand + ")";
        }
        JsonNode n = product.path("nutriments");
        BigDecimal serving = servingGrams(product);
        BigDecimal kcal = energyKcal(n, serving);
        BigDecimal protein = per100g(n, "proteins", serving);
        BigDecimal fat = per100g(n, "fat", serving);
        BigDecimal carbs = per100g(n, "carbohydrates", serving);
        if (kcal == null || protein == null || fat == null || carbs == null) {
            return Optional.empty();
        }
        kcal = round(kcal);
        protein = round(protein);
        fat = round(fat);
        carbs = round(carbs);
        boolean plausible = kcal.compareTo(BigDecimal.valueOf(900)) <= 0
                && protein.compareTo(HUNDRED) <= 0
                && fat.compareTo(HUNDRED) <= 0
                && carbs.compareTo(HUNDRED) <= 0
                && protein.add(fat).add(carbs).compareTo(HUNDRED) <= 0;
        if (!plausible) {
            return Optional.empty();
        }
        return Optional.of(
                new ProviderFood(code, name.length() > 200 ? name.substring(0, 200) : name, kcal, protein, fat, carbs));
    }

    private static BigDecimal energyKcal(JsonNode n, BigDecimal serving) {
        BigDecimal kcal = per100g(n, "energy-kcal", serving);
        if (kcal != null) {
            return kcal;
        }
        BigDecimal kj = per100g(n, "energy-kj", serving);
        if (kj == null) {
            kj = per100g(n, "energy", serving); // OFF: "energy" is in kJ
        }
        return kj == null ? null : kj.divide(KJ_PER_KCAL, 6, RoundingMode.HALF_UP);
    }

    /** {@code <base>_100g}, or {@code <base>_serving} converted with a serving size in grams; null when unknown. */
    private static BigDecimal per100g(JsonNode n, String base, BigDecimal servingGrams) {
        BigDecimal value = number(n.path(base + "_100g"));
        if (value != null) {
            return value;
        }
        if (servingGrams == null) {
            return null;
        }
        BigDecimal perServing = number(n.path(base + "_serving"));
        return perServing == null ? null : perServing.multiply(HUNDRED).divide(servingGrams, 6, RoundingMode.HALF_UP);
    }

    /** Serving size in grams, only when the product states grams (never millilitres or a guessed unit). */
    private static BigDecimal servingGrams(JsonNode product) {
        BigDecimal quantity = number(product.path("serving_quantity"));
        String unit = text(product, "serving_quantity_unit");
        if (quantity != null && quantity.signum() > 0 && "g".equalsIgnoreCase(unit)) {
            return quantity;
        }
        if (unit.isEmpty()) {
            Matcher m = GRAMS.matcher(text(product, "serving_size"));
            if (m.matches()) {
                BigDecimal grams = new BigDecimal(m.group(1).replace(',', '.'));
                return grams.signum() > 0 ? grams : null;
            }
        }
        return null;
    }

    /** A non-negative number, also from a numeric string; null when absent or malformed. */
    static BigDecimal number(JsonNode value) {
        BigDecimal v = null;
        if (value.isNumber()) {
            v = value.decimalValue();
        } else if (value.isString()) {
            try {
                v = new BigDecimal(value.asString().trim().replace(',', '.'));
            } catch (NumberFormatException ex) {
                return null;
            }
        }
        return v == null || v.signum() < 0 ? null : v;
    }

    private static BigDecimal round(BigDecimal v) {
        return v.setScale(1, RoundingMode.HALF_UP);
    }

    private static String text(JsonNode node, String field) {
        JsonNode v = node.path(field);
        return v.isString() ? v.asString().trim() : "";
    }

    private static String firstBrand(String brands) {
        int comma = brands.indexOf(',');
        return (comma < 0 ? brands : brands.substring(0, comma)).trim();
    }
}
