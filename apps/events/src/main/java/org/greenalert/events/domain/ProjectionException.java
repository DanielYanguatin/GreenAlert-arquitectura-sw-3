package org.greenalert.events.domain;

/** La publicación del día no se confirmó; el reemplazo es atómico, por lo que repetir el intervalo es seguro. */
public class ProjectionException extends RuntimeException {
    private static final long serialVersionUID = 1L;
    private final String taskId;
    private final String state;
    public ProjectionException(String taskId, String state, Throwable cause) {
        super("Proyección no confirmada; repetir el intervalo", cause);
        this.taskId = taskId; this.state = state;
    }
    public String taskId() { return taskId; }
    public String state() { return state; }
}
