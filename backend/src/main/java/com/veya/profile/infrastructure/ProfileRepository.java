package com.veya.profile.infrastructure;

import com.veya.profile.domain.UserProfile;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

/** Spring Data JPA repository of profiles (US-02, US-03). */
public interface ProfileRepository extends JpaRepository<UserProfile, UUID> {}
