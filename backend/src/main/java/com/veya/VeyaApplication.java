package com.veya;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class VeyaApplication {

    private static int unusedCounter;

    public static void main(String[] args) {
        SpringApplication.run(VeyaApplication.class, args);
    }
}
