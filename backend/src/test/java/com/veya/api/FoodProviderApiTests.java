package com.veya.api;

import static org.assertj.core.api.Assertions.assertThat;

import com.veya.integration.food.StubFoodProvider;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

/** US-05 / US-31 over real HTTP with the provider enabled against a local stub (controlled test double). */
class FoodProviderApiTests extends ApiTestSupport {

    private static final StubFoodProvider STUB = new StubFoodProvider();

    @DynamicPropertySource
    static void provider(DynamicPropertyRegistry registry) {
        registry.add("veya.food-provider.enabled", () -> "true");
        registry.add("veya.food-provider.base-url", STUB::url);
        registry.add("veya.food-provider.timeout", () -> "PT0.5S");
        // every external search reaches the stub, so the database upsert is exercised (the TTL cache is unit-tested)
        registry.add("veya.food-provider.cache-ttl", () -> "PT0S");
    }

    @AfterAll
    static void stop() {
        STUB.close();
    }

    @Test
    @DisplayName("Provider OK: products are normalized, cached with a foodId and attribution; then usable in the diary")
    void providerResultsAreCachedAndUsable() {
        TestUser user = newUser("provider");
        STUB.reset();
        JsonNode result = expect(200, "GET", "/api/v1/foods?q=quinoa&external=true", user.token(), null)
                .json();
        assertThat(result.get("providerStatus").asString()).isEqualTo("OK");
        // local USDA "Quinoa, cooked" (V12) and the stub's provider product are both returned
        List<JsonNode> provider = new ArrayList<>();
        List<String> local = new ArrayList<>();
        for (JsonNode item : result.get("items")) {
            if ("PROVIDER".equals(item.get("source").asString())) {
                provider.add(item);
            } else {
                local.add(item.get("name").asString());
            }
        }
        assertThat(local).contains("Quinoa, cooked");
        assertThat(provider).hasSize(1);
        JsonNode quinoa = provider.get(0);
        assertThat(quinoa.get("attribution").asString()).contains("Open Food Facts");
        assertThat(jdbc.queryForObject(
                        "SELECT count(*) FROM veya.food_item WHERE source = 'PROVIDER' AND external_ref = '4000000000001'",
                        Integer.class))
                .isEqualTo(1);
        Map<String, Object> entry = NutritionApiTests.manual("2026-11-16", "LUNCH", "Quinoa, cooked", 150, 180);
        entry.put("inputSource", "CATALOG");
        entry.put("foodId", quinoa.get("foodId").asLong());
        expect(201, "POST", "/api/v1/food-entries", user.token(), entry);
        // a second search updates the cached row instead of duplicating it
        expect(200, "GET", "/api/v1/foods?q=quinoa&external=true", user.token(), null);
        assertThat(STUB.requests()).isEqualTo(2);
        assertThat(jdbc.queryForObject(
                        "SELECT count(*) FROM veya.food_item WHERE external_ref = '4000000000001'", Integer.class))
                .isEqualTo(1);
    }

    @Test
    @DisplayName(
            "Search as you type (external not requested): no provider request, NOT_REQUESTED, attribution per item")
    void providerOnlyOnRequest() {
        TestUser user = newUser("local-only");
        STUB.reset();
        JsonNode result =
                expect(200, "GET", "/api/v1/foods?q=quinoa", user.token(), null).json();
        assertThat(result.get("providerStatus").asString()).isEqualTo("NOT_REQUESTED");
        // local catalogue (USDA) plus products cached by earlier provider answers (offline fallback, R1)
        assertThat(result.get("items")).isNotEmpty();
        for (JsonNode item : result.get("items")) {
            String expected =
                    "PROVIDER".equals(item.get("source").asString()) ? "Open Food Facts" : "USDA FoodData Central";
            assertThat(item.get("attribution").asString()).contains(expected);
        }
        assertThat(STUB.requests()).isZero();
    }

    @Test
    @DisplayName("Provider down: local matches -> 200 UNAVAILABLE; no matches -> 502 / 504 with manualEntryAllowed")
    void fallback() {
        TestUser user = newUser("fallback");
        STUB.reset();
        STUB.mode(StubFoodProvider.Mode.ERROR);
        assertThat(expect(200, "GET", "/api/v1/foods?q=chick&external=true", user.token(), null)
                        .json()
                        .get("providerStatus")
                        .asString())
                .isEqualTo("UNAVAILABLE");
        JsonNode unavailable = expect(502, "GET", "/api/v1/foods?q=zzzz-unknown&external=true", user.token(), null)
                .json();
        assertThat(unavailable.get("code").asString()).isEqualTo("PROVIDER_UNAVAILABLE");
        assertThat(unavailable.get("manualEntryAllowed").asBoolean()).isTrue();
        STUB.mode(StubFoodProvider.Mode.SLOW);
        assertThat(expect(504, "GET", "/api/v1/foods?q=zzzz-unknown&external=true", user.token(), null)
                        .json()
                        .get("code")
                        .asString())
                .isEqualTo("PROVIDER_TIMEOUT");
        STUB.mode(StubFoodProvider.Mode.OK);
    }
}
