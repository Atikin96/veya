package com.veya.integration.food;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;

/**
 * Controlled test double of the Open Food Facts API: a local JDK HTTP server whose behaviour each test chooses
 * (normal answer, HTTP 500, slow answer for the timeout path). No network access to the real provider is needed.
 */
public final class StubFoodProvider implements AutoCloseable {

    public enum Mode {
        OK,
        ERROR,
        SLOW,
        /** HTTP 429 with {@code Retry-After: 120}. */
        RATE_LIMITED
    }

    public static final String BODY =
            """
            {"products":[
              {"code":"4000000000001","product_name":"Quinoa, cooked","nutriments":{"energy-kcal_100g":120,
               "proteins_100g":4.4,"fat_100g":1.92,"carbohydrates_100g":21.3}},
              {"code":"4000000000002","product_name":"Implausible","nutriments":{"energy-kcal_100g":2000,
               "proteins_100g":1,"fat_100g":1,"carbohydrates_100g":1}},
              {"code":"","product_name":"No code","nutriments":{"energy-kcal_100g":100,"proteins_100g":1,
               "fat_100g":1,"carbohydrates_100g":1}},
              {"code":"4000000000003","product_name":"Missing macros","nutriments":{"energy-kcal_100g":100}}
            ]}""";

    private final HttpServer server;
    private volatile Mode mode = Mode.OK;
    private volatile String body = BODY;
    private volatile String lastUserAgent;
    private volatile String lastQuery;
    private final java.util.concurrent.atomic.AtomicInteger requests = new java.util.concurrent.atomic.AtomicInteger();

    public StubFoodProvider() {
        try {
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
        server.createContext("/cgi/search.pl", exchange -> {
            try {
                requests.incrementAndGet();
                lastUserAgent = exchange.getRequestHeaders().getFirst("User-Agent");
                lastQuery = exchange.getRequestURI().getRawQuery();
                if (mode == Mode.SLOW) {
                    Thread.sleep(1500);
                }
                int status =
                        switch (mode) {
                            case ERROR -> 500;
                            case RATE_LIMITED -> 429;
                            default -> 200;
                        };
                if (mode == Mode.RATE_LIMITED) {
                    exchange.getResponseHeaders().add("Retry-After", "120");
                }
                byte[] answer = (status == 200 ? body : "{\"error\":true}").getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(status, answer.length);
                try (OutputStream out = exchange.getResponseBody()) {
                    out.write(answer);
                }
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
            } catch (IOException ignored) {
                // client gave up (timeout test)
            } finally {
                exchange.close();
            }
        });
        // concurrent handlers: a slow answer (timeout test) must not delay the next request
        server.setExecutor(java.util.concurrent.Executors.newCachedThreadPool());
        server.start();
    }

    public String url() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    public void mode(Mode mode) {
        this.mode = mode;
    }

    /** Answers 200 with this document (until {@link #reset()}). */
    public void body(String body) {
        this.body = body;
    }

    public void reset() {
        mode = Mode.OK;
        body = BODY;
        requests.set(0);
    }

    public int requests() {
        return requests.get();
    }

    public String lastUserAgent() {
        return lastUserAgent;
    }

    public String lastQuery() {
        return lastQuery;
    }

    @Override
    public void close() {
        server.stop(0);
        ((java.util.concurrent.ExecutorService) server.getExecutor()).shutdownNow();
    }
}
