package com.veya.db;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.veya.VeyaTestDatabase;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.output.MigrateResult;
import org.flywaydb.core.api.output.ValidateResult;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Upgrade of an existing V13 database to V14 on its own PostgreSQL 17 container: the database is migrated to V13,
 * loaded with the demo data (infra/postgres/seed/demo_data.sql) and a row in the state a backward clock step leaves
 * behind. V13 rejects the ordinary update of that row (23514); after the upgrade every table holds exactly the same
 * data, Flyway validation passes and the same update succeeds.
 */
@DisplayName("V14 upgrade: existing V13 database, data intact, Flyway validation, clock-step update fixed")
class V14UpgradeTests {

    private static PostgreSQLContainer container;
    private static JdbcTemplate admin;
    private static JdbcTemplate app;
    private static ExecResult seedResult;
    private static UUID aheadUser;
    private static String v13UpdateSqlState;
    private static Map<String, String> beforeUpgrade;
    private static Map<String, String> afterUpgrade;
    private static MigrateResult upgrade;

    private static final String UPDATE_PROFILE =
            "UPDATE user_profile SET energy_target_kcal = energy_target_kcal + 1 WHERE user_id = ?";

    private static Flyway flyway(String target) {
        return Flyway.configure()
                .dataSource(
                        VeyaTestDatabase.jdbcUrl(container),
                        VeyaTestDatabase.OWNER_USER,
                        VeyaTestDatabase.OWNER_PASSWORD)
                .schemas("veya")
                .defaultSchema("veya")
                .locations("classpath:db/migration")
                .target(target)
                .load();
    }

    @BeforeAll
    static void upgradeExistingV13Database() throws Exception {
        container = VeyaTestDatabase.newContainer();
        container.start();
        admin = new JdbcTemplate(
                VeyaTestDatabase.dataSource(container, VeyaTestDatabase.ADMIN_USER, VeyaTestDatabase.ADMIN_PASSWORD));
        app = new JdbcTemplate(
                VeyaTestDatabase.dataSource(container, VeyaTestDatabase.APP_USER, VeyaTestDatabase.APP_PASSWORD));

        // 1. An existing database at V13 with application data.
        flyway("13").migrate();
        seedResult = container.execInContainer(
                "sh",
                "-c",
                "PGPASSWORD='" + VeyaTestDatabase.ADMIN_PASSWORD + "' psql -v ON_ERROR_STOP=1 -h localhost -U "
                        + VeyaTestDatabase.ADMIN_USER + " -d " + VeyaTestDatabase.DATABASE
                        + " -f /veya/seed/demo_data.sql");
        aheadUser = UUID.randomUUID();
        app.update(
                "INSERT INTO app_user (id, email, password_hash, adult_confirmed_at) VALUES (?, ?, ?, now())",
                aheadUser,
                "upgrade-" + aheadUser + "@example.org",
                "$2a$10$pL9XePYcs/Q.XU6lli4r5./ytd69..f4EML0PicWkAc8GONRasGVS");
        app.update(
                """
                INSERT INTO user_profile (user_id, goal_code, energy_target_kcal, protein_target_g, fat_target_g,
                                          carbs_target_g, created_at, updated_at)
                VALUES (?, 'MAINTAIN_WEIGHT', 1900, 100, 65, 230, now() + interval '1 hour', now() + interval '1 hour')""",
                aheadUser);

        // 2. The defect on V13: the ordinary update of a row written "later" than now() is rejected.
        try {
            app.update(UPDATE_PROFILE, aheadUser);
            v13UpdateSqlState = "no error";
        } catch (RuntimeException e) {
            v13UpdateSqlState = sqlState(e);
        }

        // 3. Upgrade to the latest version.
        beforeUpgrade = snapshot();
        upgrade = flyway("latest").migrate();
        afterUpgrade = snapshot();
    }

    @AfterAll
    static void stop() {
        if (container != null) {
            container.stop();
        }
    }

    /** md5 of every row of every table (ordered by the full row text), keyed by table name. */
    private static Map<String, String> snapshot() {
        List<String> tables = admin.queryForList(
                """
                SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'veya' AND c.relkind = 'r' AND c.relname <> 'flyway_schema_history'
                ORDER BY c.relname""",
                String.class);
        Map<String, String> result = new LinkedHashMap<>();
        for (String table : tables) {
            result.put(
                    table,
                    admin.queryForObject(
                            "SELECT count(*) || ':' || coalesce(md5(string_agg(t::text, '|' ORDER BY t::text)), '-') FROM "
                                    + table + " t",
                            String.class));
        }
        return result;
    }

    private static String sqlState(Throwable throwable) {
        for (Throwable t = throwable; t != null; t = t.getCause()) {
            if (t instanceof SQLException sql && sql.getSQLState() != null) {
                return sql.getSQLState();
            }
        }
        return null;
    }

    @Test
    @DisplayName("Before the upgrade: V13 with demo data, and the clock-step update fails with 23514")
    void v13State() {
        assertThat(seedResult.getExitCode()).as(seedResult.getStderr()).isZero();
        assertThat(beforeUpgrade.get("app_user")).doesNotStartWith("0:");
        assertThat(v13UpdateSqlState).isEqualTo("23514");
    }

    @Test
    @DisplayName("The upgrade applies exactly V14 and Flyway validation passes")
    void upgradeAppliesV14() {
        assertThat(upgrade.success).isTrue();
        assertThat(upgrade.initialSchemaVersion).isEqualTo("13");
        assertThat(upgrade.targetSchemaVersion).isEqualTo("14");
        assertThat(upgrade.migrationsExecuted).isEqualTo(1);

        ValidateResult validation = flyway("latest").validateWithResult();
        assertThat(validation.validationSuccessful)
                .as(String.valueOf(validation.invalidMigrations))
                .isTrue();
        assertThat(flyway("latest").info().current().getVersion().getVersion()).isEqualTo("14");
    }

    @Test
    @DisplayName("Every table holds exactly the same rows after the upgrade (no data is changed)")
    void dataIntact() {
        assertThat(afterUpgrade).isEqualTo(beforeUpgrade);
    }

    @Test
    @DisplayName("After the upgrade the same update succeeds; updated_at stays >= created_at")
    void clockStepUpdateWorksAfterUpgrade() {
        assertThat(app.update(UPDATE_PROFILE, aheadUser)).isEqualTo(1);

        Map<String, Object> row = admin.queryForMap(
                "SELECT energy_target_kcal, updated_at >= created_at AS ordered, updated_at = created_at AS kept "
                        + "FROM user_profile WHERE user_id = ?",
                aheadUser);
        assertThat(row.get("energy_target_kcal")).isEqualTo(1901);
        assertThat(row.get("ordered")).isEqualTo(true);
        assertThat(row.get("kept")).isEqualTo(true);
    }

    @Test
    @DisplayName("Timestamp CHECK constraints still reject an inconsistent row after the upgrade")
    void constraintsStillEnforced() {
        assertThatThrownBy(() -> app.update("UPDATE user_consent SET withdrawn_at = granted_at - interval '1 second' "
                        + "WHERE withdrawn_at IS NULL AND user_id = (SELECT user_id FROM user_consent "
                        + "WHERE withdrawn_at IS NULL LIMIT 1)"))
                .satisfies(e -> assertThat(sqlState(e)).isEqualTo("23514"));
    }
}
