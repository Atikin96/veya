package com.veya.recovery.application;

import static com.veya.planning.api.Fixtures.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.veya.planning.api.PlanQueries;
import com.veya.planning.api.PlanQueries.PlanView;
import com.veya.profile.api.ProfileLookup;
import com.veya.recovery.application.RecoveryEdits.EditRequest;
import com.veya.recovery.infrastructure.RecoveryRepository;
import com.veya.recovery.infrastructure.RecoveryRepository.ChangeRow;
import com.veya.recovery.infrastructure.RecoveryRepository.DecisionRow;
import com.veya.recovery.infrastructure.RecoveryRepository.ProposalRow;
import com.veya.shared.web.ApiException;
import com.veya.shared.web.ErrorCode;
import java.math.BigDecimal;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.postgresql.util.PSQLException;
import org.postgresql.util.ServerErrorMessage;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.UncategorizedSQLException;

/** RecoveryService with test doubles (Mockito) for the repositories: authorization, version and decision rules. */
@Tag("unit")
@DisplayName("RecoveryService: ownership, version checks and decision error mapping (US-18, NFR-10)")
class RecoveryServiceTest {

    private final PlanQueries plans = mock(PlanQueries.class);
    private final ProfileLookup profiles = mock(ProfileLookup.class);
    private final RecoveryRepository repository = mock(RecoveryRepository.class);
    private final RecoveryService service = new RecoveryService(plans, profiles, repository);
    private final UUID owner = UUID.randomUUID();
    private final UUID proposalId = UUID.randomUUID();

    @BeforeEach
    void proposal() {
        when(repository.find(proposalId))
                .thenReturn(Optional.of(
                        new ProposalRow(proposalId, UUID.randomUUID(), owner, 1, 1, "PENDING", Instant.now())));
    }

    @Test
    @DisplayName("EDIT through decide() without per-change choices -> INVALID_EDIT before anything is read")
    void editNeedsChoices() {
        assertThatThrownBy(() -> service.decide(owner, proposalId, "EDIT", 1))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.INVALID_EDIT));
        verify(repository, never()).decide(any(), any(), anyString(), anyInt());
    }

    @Test
    @DisplayName("Another user's proposal -> 403, unknown -> 404; the procedure is never called")
    void ownership() {
        assertThatThrownBy(() -> service.decide(UUID.randomUUID(), proposalId, "ACCEPT", 1))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.ACCESS_DENIED));
        assertThatThrownBy(() -> service.decide(owner, UUID.randomUUID(), "ACCEPT", 1))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.RESOURCE_NOT_FOUND));
        verify(repository, never()).decide(any(), any(), anyString(), anyInt());
    }

    @Test
    @DisplayName(
            "Stale baseVersion -> 409 STALE_PLAN_VERSION with currentVersion; already decided -> 409 PROPOSAL_ALREADY_DECIDED")
    void versionAndRepeat() {
        assertThatThrownBy(() -> service.decide(owner, proposalId, "ACCEPT", 2))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.code()).isEqualTo(ErrorCode.STALE_PLAN_VERSION);
                    assertThat(e.properties()).containsEntry("currentVersion", 1);
                });
        when(repository.decision(proposalId)).thenReturn(Optional.of(new DecisionRow("ACCEPT", Instant.now())));
        assertThatThrownBy(() -> service.decide(owner, proposalId, "ACCEPT", 1))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PROPOSAL_ALREADY_DECIDED));
    }

    @Test
    @DisplayName(
            "A concurrent winner detected by the database procedure (VY409 'already decided') is reported as already decided")
    void lostRace() {
        when(repository.decision(proposalId)).thenReturn(Optional.empty());
        when(repository.decide(owner, proposalId, "ACCEPT", 1))
                .thenThrow(new DataIntegrityViolationException(
                        "x",
                        new PSQLException(new ServerErrorMessage("SERROR\0CVY409\0MProposal is already decided\0"))));
        assertThatThrownBy(() -> service.decide(owner, proposalId, "ACCEPT", 1))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PROPOSAL_ALREADY_DECIDED));
    }

    @Test
    @DisplayName("Proposal creation requires recoveryRequired and the current version")
    void createPreconditions() {
        var notRequired = plan(false, mealItem(SALMON, "DINNER", "19:30", "PLANNED"));
        when(plans.ownedPlan(owner, notRequired.planId())).thenReturn(notRequired);
        assertThatThrownBy(() -> service.create(owner, notRequired.planId(), null))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.RECOVERY_NOT_REQUIRED));
        assertThatThrownBy(() -> service.create(owner, notRequired.planId(), 3))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.STALE_PLAN_VERSION));
        verify(repository, never()).insert(any(), anyInt(), any());
    }

    @Test
    @DisplayName("Totals after acceptance: replaced meal kcal removed, new meal kcal added, workouts ignored")
    void remainingAfter() {
        ChangeRow replaceDinner = new ChangeRow(
                UUID.randomUUID(),
                1,
                "REPLACE",
                mealItem(SALMON, "DINNER", "19:30", "PLANNED"),
                "MEAL",
                "DINNER",
                null,
                TOFU.id(),
                TOFU.name(),
                null,
                null,
                TOFU.kcal(),
                null,
                null,
                null,
                null,
                "INGREDIENT",
                "r");
        ChangeRow addWorkout = new ChangeRow(
                UUID.randomUUID(),
                2,
                "ADD",
                null,
                "WORKOUT",
                null,
                null,
                null,
                null,
                CIRCUIT.id(),
                CIRCUIT.name(),
                null,
                null,
                null,
                null,
                20,
                "TIME",
                "r");
        ChangeRow removeWorkout = new ChangeRow(
                UUID.randomUUID(),
                3,
                "REMOVE",
                workoutItem(RUN, "18:00", 30, "PLANNED"),
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                "TIME",
                "r");
        assertThat(RecoveryService.remainingAfter(
                        new BigDecimal("560.5"), List.of(replaceDinner, addWorkout, removeWorkout)))
                .isEqualByComparingTo("565.4");
        assertThat(RecoveryService.remainingAfter(BigDecimal.TEN, List.of())).isEqualByComparingTo("10");
    }

    // ---- US-18 EDIT (Q12 option b) ----

    private ChangeRow replaceDinner(UUID id) {
        return new ChangeRow(
                id,
                1,
                "REPLACE",
                mealItem(SALMON, "DINNER", "19:30", "PLANNED"),
                "MEAL",
                "DINNER",
                LocalTime.of(19, 30),
                TOFU.id(),
                TOFU.name(),
                null,
                null,
                TOFU.kcal(),
                TOFU.proteinG(),
                TOFU.fatG(),
                TOFU.carbsG(),
                null,
                "INGREDIENT",
                "r");
    }

    private UUID editable() {
        UUID changeId = UUID.randomUUID();
        PlanView plan = plan(true, mealItem(SALMON, "DINNER", "19:30", "PLANNED"));
        ProposalRow row = repository.find(proposalId).orElseThrow();
        when(plans.ownedPlan(owner, row.planId())).thenReturn(plan);
        when(plans.meals()).thenReturn(MEALS);
        when(plans.exercises()).thenReturn(EXERCISES);
        when(plans.conditions(owner, plan.date())).thenReturn(unrestricted());
        when(repository.changes(proposalId)).thenReturn(List.of(replaceDinner(changeId)));
        when(repository.decision(proposalId))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(new DecisionRow("EDIT", Instant.now())));
        return changeId;
    }

    @Test
    @DisplayName("Valid EDIT: the resolved choices (catalogue nutrition scaled by portion) are passed to the procedure")
    void editApplied() {
        UUID changeId = editable();

        var decision = service.edit(
                owner,
                proposalId,
                1,
                List.of(new EditRequest(changeId, "APPLY", BUCKWHEAT.id(), null, null, null, 50)));

        assertThat(decision.decision()).isEqualTo("EDIT");
        verify(repository)
                .decideEdit(
                        eq(owner),
                        eq(proposalId),
                        eq(1),
                        contains("\"mealId\":9,\"plannedTime\":\"19:30\",\"portionPercent\":50,\"kcal\":223.5"));
    }

    @Test
    @DisplayName("Invalid EDIT (meal breaks a hard constraint) -> 400 INVALID_EDIT with field errors; nothing stored")
    void editInvalid() {
        UUID changeId = editable();

        assertThatThrownBy(() -> service.edit(
                        owner,
                        proposalId,
                        1,
                        List.of(new EditRequest(changeId, "APPLY", OATMEAL.id(), null, null, null, null))))
                .isInstanceOfSatisfying(ApiException.class, e -> {
                    assertThat(e.code()).isEqualTo(ErrorCode.INVALID_EDIT);
                    assertThat(e.errors()).extracting(f -> f.field()).containsExactly("edits[0].mealId");
                });
        verify(repository, never()).decideEdit(any(), any(), anyInt(), anyString());
    }

    @Test
    @DisplayName("EDIT with a stale baseVersion -> 409 before validation; nothing stored (NFR-10)")
    void editStale() {
        assertThatThrownBy(() -> service.edit(owner, proposalId, 2, List.of()))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.STALE_PLAN_VERSION));
        verify(repository, never()).decideEdit(any(), any(), anyInt(), anyString());
    }

    @Test
    @DisplayName("Procedure errors: VY400 -> INVALID_EDIT, VY409 'already decided' -> PROPOSAL_ALREADY_DECIDED")
    void editProcedureErrors() {
        UUID changeId = editable();
        List<EditRequest> apply = List.of(new EditRequest(changeId, "APPLY", null, null, null, null, null));
        when(repository.decideEdit(eq(owner), eq(proposalId), eq(1), anyString()))
                .thenThrow(new UncategorizedSQLException("x", "CALL", new SQLException("bad edit", "VY400")))
                .thenThrow(new DataIntegrityViolationException(
                        "x",
                        new PSQLException(new ServerErrorMessage("SERROR\0CVY409\0MProposal is already decided\0"))));

        assertThatThrownBy(() -> service.edit(owner, proposalId, 1, apply))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.INVALID_EDIT));
        when(repository.decision(proposalId)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> service.edit(owner, proposalId, 1, apply))
                .isInstanceOfSatisfying(
                        ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.PROPOSAL_ALREADY_DECIDED));
    }
}
