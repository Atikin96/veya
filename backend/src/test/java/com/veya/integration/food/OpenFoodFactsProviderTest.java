package com.veya.integration.food;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.veya.integration.food.FoodProvider.ProviderFood;
import com.veya.integration.food.FoodProvider.ProviderRateLimitedException;
import com.veya.integration.food.FoodProvider.ProviderTimeoutException;
import com.veya.integration.food.FoodProvider.ProviderUnavailableException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

@Tag("unit")
@DisplayName("OpenFoodFactsProvider against a stub server: normalization, invalid products, rate limits, failures")
class OpenFoodFactsProviderTest {

    private static StubFoodProvider stub;
    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** A clock the tests move forward. */
    private static final class MutableClock extends Clock {
        private Instant now = Instant.parse("2026-12-15T10:00:00Z");

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @BeforeAll
    static void start() {
        stub = new StubFoodProvider();
    }

    @AfterAll
    static void stop() {
        stub.close();
    }

    @BeforeEach
    void reset() {
        stub.reset();
    }

    private static OpenFoodFactsProvider provider() {
        return new OpenFoodFactsProvider(true, stub.url(), Duration.ofMillis(500), "", 8, Clock.systemUTC());
    }

    private static List<ProviderFood> parse(String products) {
        return OpenFoodFactsProvider.parse(JSON.readTree("{\"products\":[" + products + "]}"), 10);
    }

    @Test
    @DisplayName("Products are normalized per 100 g (one decimal); incomplete or implausible products are skipped")
    void normalizes() {
        List<ProviderFood> foods = provider().search("quinoa", 10);
        assertThat(foods).singleElement().satisfies(f -> {
            assertThat(f.externalRef()).isEqualTo("4000000000001");
            assertThat(f.name()).isEqualTo("Quinoa, cooked");
            assertThat(f.kcalPer100g()).isEqualByComparingTo("120.0");
            assertThat(f.fatPer100g()).isEqualByComparingTo("1.9");
        });
        assertThat(provider().enabled()).isTrue();
        assertThat(provider().attribution()).contains("Open Food Facts", "ODbL");
        assertThat(stub.lastQuery()).contains("search_terms=quinoa", "json=1", "fields=code,product_name");
    }

    @Test
    @DisplayName("Energy only in kJ is converted with 4.184 kJ/kcal; 'energy' without a unit is kJ")
    void kilojoules() {
        List<ProviderFood> foods = parse(
                """
                {"code":"1","product_name":"Oat drink","nutriments":{"energy-kj_100g":209.2,"proteins_100g":1,
                 "fat_100g":1.5,"carbohydrates_100g":6.6}},
                {"code":"2","product_name":"Crackers","nutriments":{"energy_100g":1841,"proteins_100g":10,
                 "fat_100g":12,"carbohydrates_100g":70}}""");
        assertThat(foods).hasSize(2);
        assertThat(foods.get(0).kcalPer100g()).isEqualByComparingTo("50.0");
        assertThat(foods.get(1).kcalPer100g()).isEqualByComparingTo("440.0");
    }

    @Test
    @DisplayName("Per-serving values are scaled to 100 g only when the serving size is stated in grams")
    void perServing() {
        List<ProviderFood> foods = parse(
                """
                {"code":"1","product_name":"Bar","serving_quantity":40,"serving_quantity_unit":"g",
                 "nutriments":{"energy-kcal_serving":180,"proteins_serving":8,"fat_serving":6,"carbohydrates_serving":22}},
                {"code":"2","product_name":"Yogurt cup","serving_size":"125 g",
                 "nutriments":{"energy-kcal_serving":100,"proteins_serving":5,"fat_serving":3.75,"carbohydrates_serving":12.5}},
                {"code":"3","product_name":"Juice","serving_quantity":250,"serving_quantity_unit":"ml",
                 "nutriments":{"energy-kcal_serving":110,"proteins_serving":1,"fat_serving":0,"carbohydrates_serving":26}},
                {"code":"4","product_name":"Unknown unit","serving_quantity":30,
                 "nutriments":{"energy-kcal_serving":120,"proteins_serving":3,"fat_serving":5,"carbohydrates_serving":15}}""");
        assertThat(foods).hasSize(2);
        assertThat(foods.get(0)).satisfies(f -> {
            assertThat(f.kcalPer100g()).isEqualByComparingTo("450.0");
            assertThat(f.proteinPer100g()).isEqualByComparingTo("20.0");
            assertThat(f.fatPer100g()).isEqualByComparingTo("15.0");
            assertThat(f.carbsPer100g()).isEqualByComparingTo("55.0");
        });
        assertThat(foods.get(1)).satisfies(f -> {
            assertThat(f.kcalPer100g()).isEqualByComparingTo("80.0");
            assertThat(f.fatPer100g()).isEqualByComparingTo("3.0");
        });
    }

    @Test
    @DisplayName("Numeric strings are accepted; malformed, negative or missing values skip the product (never 0)")
    void malformedValues() {
        List<ProviderFood> foods = parse(
                """
                {"code":"1","product_name":"String values","nutriments":{"energy-kcal_100g":"250","proteins_100g":"7,5",
                 "fat_100g":"10","carbohydrates_100g":"30.04"}},
                {"code":"2","product_name":"Text value","nutriments":{"energy-kcal_100g":"n/a","proteins_100g":1,
                 "fat_100g":1,"carbohydrates_100g":1}},
                {"code":"3","product_name":"Negative","nutriments":{"energy-kcal_100g":100,"proteins_100g":-1,
                 "fat_100g":1,"carbohydrates_100g":1}},
                {"code":"4","product_name":"No carbs","nutriments":{"energy-kcal_100g":100,"proteins_100g":1,
                 "fat_100g":1}},
                {"code":"5","product_name":"Macro over 100","nutriments":{"energy-kcal_100g":100,"proteins_100g":101,
                 "fat_100g":0,"carbohydrates_100g":0}},
                {"code":"6","product_name":"Real zero","nutriments":{"energy-kcal_100g":0,"proteins_100g":0,
                 "fat_100g":0,"carbohydrates_100g":0}}""");
        assertThat(foods).extracting(ProviderFood::externalRef).containsExactly("1", "6");
        assertThat(foods.get(0).proteinPer100g()).isEqualByComparingTo("7.5");
        assertThat(foods.get(0).carbsPer100g()).isEqualByComparingTo("30.0");
        assertThat(foods.get(1).kcalPer100g()).isEqualByComparingTo("0.0"); // a stated 0 stays a value
    }

    @Test
    @DisplayName("Duplicate barcodes are returned once; the first brand is added; English name as fallback")
    void dedupeAndNames() {
        List<ProviderFood> foods = parse(
                """
                {"code":"7","product_name":"Muesli","brands":"Acme, Other","nutriments":{"energy-kcal_100g":370,
                 "proteins_100g":10,"fat_100g":6,"carbohydrates_100g":64}},
                {"code":"7","product_name":"Muesli copy","nutriments":{"energy-kcal_100g":1,"proteins_100g":1,
                 "fat_100g":1,"carbohydrates_100g":1}},
                {"code":8,"product_name":"","product_name_en":"Acme oat bar","brands":"Acme",
                 "nutriments":{"energy-kcal_100g":400,"proteins_100g":8,"fat_100g":15,"carbohydrates_100g":60}},
                {"code":"9","product_name":"","nutriments":{"energy-kcal_100g":1,"proteins_100g":1,
                 "fat_100g":1,"carbohydrates_100g":1}}""");
        assertThat(foods)
                .extracting(ProviderFood::externalRef, ProviderFood::name)
                .containsExactly(
                        org.assertj.core.groups.Tuple.tuple("7", "Muesli (Acme)"),
                        org.assertj.core.groups.Tuple.tuple("8", "Acme oat bar"));
    }

    @Test
    @DisplayName("User-Agent is 'VEYA/1.0' plus the configured contact; no personal default")
    void userAgent() {
        provider().search("quinoa", 10);
        assertThat(stub.lastUserAgent()).startsWith("VEYA/1.0").doesNotContain("@");
        assertThat(OpenFoodFactsProvider.userAgent("ops@example.org")).isEqualTo("VEYA/1.0 (ops@example.org)");
        assertThat(OpenFoodFactsProvider.userAgent("  ")).isEqualTo("VEYA/1.0");
        assertThat(OpenFoodFactsProvider.userAgent("a)\r\nX: y")).isEqualTo("VEYA/1.0 (aX: y)");
    }

    @Test
    @DisplayName("HTTP 429 with Retry-After: no request is sent until the back-off has passed")
    void backOffAfter429() {
        MutableClock clock = new MutableClock();
        OpenFoodFactsProvider p = new OpenFoodFactsProvider(true, stub.url(), Duration.ofMillis(500), "", 8, clock);
        stub.mode(StubFoodProvider.Mode.RATE_LIMITED);
        assertThatThrownBy(() -> p.search("quinoa", 10))
                .isInstanceOfSatisfying(ProviderRateLimitedException.class, e -> assertThat(e.retryAfter())
                        .isEqualTo(Duration.ofSeconds(120)));
        stub.mode(StubFoodProvider.Mode.OK);
        assertThatThrownBy(() -> p.search("quinoa", 10)).isInstanceOf(ProviderRateLimitedException.class);
        assertThat(stub.requests()).isEqualTo(1);

        clock.now = clock.now.plusSeconds(120);
        assertThat(p.search("quinoa", 10)).hasSize(1);
        assertThat(stub.requests()).isEqualTo(2);
    }

    @Test
    @DisplayName("At most max-requests-per-minute provider requests in any minute (OFF allows 10 searches/min)")
    void requestBudget() {
        MutableClock clock = new MutableClock();
        OpenFoodFactsProvider p = new OpenFoodFactsProvider(true, stub.url(), Duration.ofMillis(500), "", 2, clock);
        p.search("a1", 10);
        clock.now = clock.now.plusSeconds(30);
        p.search("a2", 10);
        assertThatThrownBy(() -> p.search("a3", 10))
                .isInstanceOfSatisfying(ProviderRateLimitedException.class, e -> assertThat(e.retryAfter())
                        .isEqualTo(Duration.ofSeconds(30)));
        assertThat(stub.requests()).isEqualTo(2);
        clock.now = clock.now.plusSeconds(31);
        p.search("a4", 10);
        assertThat(stub.requests()).isEqualTo(3);
    }

    @Test
    @DisplayName("Retry-After: seconds are honoured (capped at 10 min); missing or an HTTP date -> 60 s")
    void retryAfterHeader() {
        assertThat(OpenFoodFactsProvider.retryAfter(Optional.of("5"))).isEqualTo(Duration.ofSeconds(5));
        assertThat(OpenFoodFactsProvider.retryAfter(Optional.of("86400"))).isEqualTo(Duration.ofMinutes(10));
        assertThat(OpenFoodFactsProvider.retryAfter(Optional.empty())).isEqualTo(Duration.ofSeconds(60));
        assertThat(OpenFoodFactsProvider.retryAfter(Optional.of("Wed, 21 Oct 2026 07:28:00 GMT")))
                .isEqualTo(Duration.ofSeconds(60));
        assertThat(OpenFoodFactsProvider.retryAfter(Optional.of("0"))).isEqualTo(Duration.ofSeconds(60));
    }

    @Test
    @DisplayName(
            "HTTP 500 -> ProviderUnavailableException; slow answer -> ProviderTimeoutException; unreachable -> unavailable")
    void failures() {
        stub.mode(StubFoodProvider.Mode.ERROR);
        assertThatThrownBy(() -> provider().search("quinoa", 10)).isInstanceOf(ProviderUnavailableException.class);
        stub.mode(StubFoodProvider.Mode.SLOW);
        assertThatThrownBy(() -> provider().search("quinoa", 10)).isInstanceOf(ProviderTimeoutException.class);
        assertThatThrownBy(() -> new OpenFoodFactsProvider(
                                true, "http://127.0.0.1:1", Duration.ofMillis(300), "", 8, Clock.systemUTC())
                        .search("x", 1))
                .isInstanceOf(ProviderUnavailableException.class);
        stub.body("not json");
        stub.mode(StubFoodProvider.Mode.OK);
        assertThatThrownBy(() -> provider().search("quinoa", 10)).isInstanceOf(ProviderUnavailableException.class);
        assertThatThrownBy(() ->
                        new OpenFoodFactsProvider(true, stub.url(), Duration.ofMillis(300), "", 0, Clock.systemUTC()))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
