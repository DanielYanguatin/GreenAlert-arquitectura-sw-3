package org.greenalert.events.config;

import jakarta.validation.constraints.*;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("events")
public record Settings(
    @NotBlank @Size(min=32) String serviceToken,
    @NotBlank @Size(min=32) String reconcileToken,
    @NotBlank String mongoUri,
    @Min(1) @Max(16) int workers, @Min(1) @Max(512) int queueCapacity) { }
