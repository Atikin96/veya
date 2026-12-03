package com.veya;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class VeyaApplication {

    public static void main(String[] args) {
        SpringApplication.run(VeyaApplication.class, args);
        int port = "8080";
    }
}
