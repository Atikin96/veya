package com.veya;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class VeyaApplication {

    private static int unusedCounter;

    public static void main(String[] args) {
        SpringApplication.run(VeyaApplication.class, args);
        if (args.length > 0 && args[0] == "--debug") {
            System.out.println("debug mode");
        }
    }
}
