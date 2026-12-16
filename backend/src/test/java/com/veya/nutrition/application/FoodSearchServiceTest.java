package com.veya.nutrition.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.veya.integration.food.FoodProvider;
import com.veya.integration.food.FoodProvider.ProviderFood;
import com.veya.integration.food.FoodProvider.ProviderRateLimitedException;
import com.veya.integration.food.FoodProvider.ProviderTimeoutException;
import com.veya.integration.food.FoodProvider.ProviderUnavailableException;
import com.veya.nutrition.infrastructure.CatalogRepository;
import com.veya.nutrition.infrastructure.CatalogRepository.FoodRow;
import com.veya.shared.web.ApiException;
import com.veya.shared.web.ErrorCode;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

@Tag("unit")
@DisplayName("FoodSearchService: provider fallback rules (US-05, US-31, AQ-7)")
class FoodSearchServiceTest {

    /** A clock the tests move forward. */
    private static final class MutableClock extends Clock {
        private Instant now = Instant.parse("2026-12-15T10:00:00Z");

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    private final CatalogRepository catalog = mock(CatalogRepository.class);
    private final FoodProvider provider = mock(FoodProvider.class);
    private final MutableClock clock = new MutableClock();
    private final FoodSearchService service = new FoodSearchService(catalog, provider, Duration.ofHours(24), 2, clock);
    private final FoodRow local = new FoodRow(
            4,
            "Chicken breast, cooked",
            "LOCAL",
            new BigDecimal("165.0"),
            BigDecimal.ONE,
            BigDecimal.ONE,
            BigDecimal.ZERO,
            "USDA_FDC_SR_LEGACY");
    private final ProviderFood quinoa =
            new ProviderFood("400", "Quinoa", new BigDecimal("120"), BigDecimal.ONE, BigDecimal.ONE, BigDecimal.TEN);
    private final FoodRow cached = new FoodRow(
            77, "Quinoa", "PROVIDER", new BigDecimal("120"), BigDecimal.ONE, BigDecimal.ONE, BigDecimal.TEN, null);

    @Test
    @DisplayName("No provider configured: local catalogue only, providerStatus DISABLED, the provider is never called")
    void disabled() {
        when(catalog.searchFoods("chick", 20)).thenReturn(List.of(local));
        FoodSearchService.Result r = service.search("chick", 20, true);
        assertThat(r.providerStatus()).isEqualTo("DISABLED");
        assertThat(r.items()).containsExactly(local);
        verify(provider, never()).search(any(), anyInt());
    }

    @Test
    @DisplayName("Provider enabled but not requested (search as you type): local only, NOT_REQUESTED, no request")
    void notRequested() {
        when(provider.enabled()).thenReturn(true);
        when(catalog.searchFoods("chick", 20)).thenReturn(List.of(local));
        FoodSearchService.Result r = service.search("chick", 20, false);
        assertThat(r.providerStatus()).isEqualTo("NOT_REQUESTED");
        assertThat(r.items()).containsExactly(local);
        verify(provider, never()).search(any(), anyInt());
    }

    @Test
    @DisplayName("Provider answers: products are cached and merged after the local matches, providerStatus OK")
    void providerOk() {
        when(provider.enabled()).thenReturn(true);
        when(catalog.searchFoods("qu", 20)).thenReturn(List.of(local));
        when(provider.search("qu", 20)).thenReturn(List.of(quinoa));
        when(catalog.cacheProviderFood(quinoa)).thenReturn(cached);
        FoodSearchService.Result r = service.search("qu", 20, true);
        assertThat(r.providerStatus()).isEqualTo("OK");
        assertThat(r.items()).containsExactly(local, cached);
    }

    @Test
    @DisplayName(
            "The same query within the TTL is answered from the cache (case-insensitive); after the TTL it is re-sent")
    void cachesAnswersForTheTtl() {
        when(provider.enabled()).thenReturn(true);
        when(catalog.searchFoods(any(), anyInt())).thenReturn(List.of());
        when(provider.search(any(), anyInt())).thenReturn(List.of(quinoa));
        when(catalog.cacheProviderFood(quinoa)).thenReturn(cached);

        assertThat(service.search("Quinoa", 20, true).items()).containsExactly(cached);
        assertThat(service.search("quinoa", 20, true).items()).containsExactly(cached);
        verify(provider, times(1)).search(any(), anyInt());

        clock.now = clock.now.plus(Duration.ofHours(24));
        assertThat(service.search("quinoa", 20, true).providerStatus()).isEqualTo("OK");
        verify(provider, times(2)).search(any(), anyInt());
    }

    @Test
    @DisplayName("The cache is bounded: the least recently used query is evicted")
    void cacheIsBounded() {
        when(provider.enabled()).thenReturn(true);
        when(catalog.searchFoods(any(), anyInt())).thenReturn(List.of());
        when(provider.search(any(), anyInt())).thenReturn(List.of(quinoa));
        when(catalog.cacheProviderFood(quinoa)).thenReturn(cached);

        service.search("aa", 20, true);
        service.search("bb", 20, true);
        service.search("cc", 20, true); // size 2: "aa" is evicted
        service.search("bb", 20, true);
        verify(provider, times(3)).search(any(), anyInt());
        service.search("aa", 20, true);
        verify(provider, times(4)).search(any(), anyInt());
    }

    @Test
    @DisplayName("Provider fails with local matches -> 200 UNAVAILABLE; without -> 502 / 504 with manualEntryAllowed")
    void fallback() {
        when(provider.enabled()).thenReturn(true);
        when(catalog.searchFoods("chick", 20)).thenReturn(List.of(local));
        when(provider.search(any(), anyInt())).thenThrow(new ProviderUnavailableException("down", null));
        assertThat(service.search("chick", 20, true).providerStatus()).isEqualTo("UNAVAILABLE");

        when(catalog.searchFoods("quinoa", 20)).thenReturn(List.of());
        assertThatThrownBy(() -> service.search("quinoa", 20, true)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.code()).isEqualTo(ErrorCode.PROVIDER_UNAVAILABLE);
            assertThat(e.properties()).containsEntry("manualEntryAllowed", true);
        });

        doThrow(new ProviderTimeoutException("slow", null)).when(provider).search(any(), anyInt());
        assertThatThrownBy(() -> service.search("quinoa", 20, true))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PROVIDER_TIMEOUT));
        assertThat(service.search("chick", 20, true).providerStatus()).isEqualTo("UNAVAILABLE");
    }

    @Test
    @DisplayName("Rate-limited provider: local matches -> UNAVAILABLE; none -> 502 with manualEntryAllowed")
    void rateLimited() {
        when(provider.enabled()).thenReturn(true);
        when(catalog.searchFoods("chick", 20)).thenReturn(List.of(local));
        when(catalog.searchFoods("quinoa", 20)).thenReturn(List.of());
        when(provider.search(any(), anyInt()))
                .thenThrow(new ProviderRateLimitedException("429", Duration.ofSeconds(60)));

        assertThat(service.search("chick", 20, true).providerStatus()).isEqualTo("UNAVAILABLE");
        assertThatThrownBy(() -> service.search("quinoa", 20, true)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.code()).isEqualTo(ErrorCode.PROVIDER_UNAVAILABLE);
            assertThat(e.properties()).containsEntry("manualEntryAllowed", true);
        });
    }
}
