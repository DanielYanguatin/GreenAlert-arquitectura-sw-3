package org.greenalert.events.config;

import com.mongodb.*;
import com.mongodb.client.*;
import java.util.concurrent.TimeUnit;
import org.springframework.context.annotation.*;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.security.*;

@Configuration
public class Infrastructure {
    // La URI decide host, base, usuario y TLS: mongodb:// en local, mongodb+srv:// en un servicio gestionado.
    @Bean(destroyMethod="close")
    MongoClient mongoClient(Settings s) {
        return MongoClients.create(MongoClientSettings.builder().applyConnectionString(new ConnectionString(s.mongoUri()))
            .applicationName("greenalert-events").writeConcern(WriteConcern.MAJORITY)
            .applyToClusterSettings(c -> c.serverSelectionTimeout(5, TimeUnit.SECONDS))
            .applyToSocketSettings(c -> c.connectTimeout(5, TimeUnit.SECONDS).readTimeout(10, TimeUnit.SECONDS)).build());
    }

    @Bean
    MongoDatabase eventsDatabase(MongoClient client, Settings s) {
        String name = new ConnectionString(s.mongoUri()).getDatabase();
        if (name == null) throw new IllegalArgumentException("EVENTS_MONGO_URI debe indicar la base de datos");
        return client.getDatabase(name);
    }

    @Bean
    ThreadPoolTaskExecutor eventExecutor(Settings s) {
        var executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(s.workers());
        executor.setMaxPoolSize(s.workers());
        executor.setQueueCapacity(s.queueCapacity());
        executor.setThreadNamePrefix("events-io-");
        executor.setWaitForTasksToCompleteOnShutdown(true);
        executor.setAwaitTerminationSeconds(25);
        return executor;
    }

    @Bean OpenAPI openApi() {
        return new OpenAPI().info(new Info().title("GreenAlert Events").version("1.0.0")
            .description("API interna. Identidad de servicio, no credenciales de usuarios. Rangos [from,to) UTC."))
            .components(new Components().addSecuritySchemes("service", new SecurityScheme()
                .type(SecurityScheme.Type.HTTP).scheme("bearer")))
            .addSecurityItem(new SecurityRequirement().addList("service"));
    }
}
