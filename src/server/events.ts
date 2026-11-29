export class Events {
  private clients = new Set<ReadableStreamDefaultController<Uint8Array>>();
  private encoder = new TextEncoder();
  private heartbeat: ReturnType<typeof setInterval>;
  constructor() {
    this.heartbeat = setInterval(() => this.send(": heartbeat\n\n"), 15_000);
    this.heartbeat.unref();
  }
  publish(): void {
    this.send(`event: change\ndata: {}\n\n`);
  }
  private send(message: string): void {
    const bytes = this.encoder.encode(message);
    for (const client of this.clients) {
      // Bound slow-client buffering; a reconnect performs a complete refresh.
      if ((client.desiredSize ?? 0) < -5) {
        try {
          client.close();
        } catch {}
        this.clients.delete(client);
        continue;
      }
      try {
        client.enqueue(bytes);
      } catch {
        this.clients.delete(client);
      }
    }
  }
  response(signal: AbortSignal): Response {
    let controller: ReadableStreamDefaultController<Uint8Array>;
    const cleanup = () => {
      this.clients.delete(controller);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      cleanup();
      try {
        controller.close();
      } catch {}
    };
    const stream = new ReadableStream<Uint8Array>({
      start: (value) => {
        controller = value;
        this.clients.add(controller);
        controller.enqueue(
          this.encoder.encode("retry: 1500\nevent: ready\ndata: {}\n\n"),
        );
        if (signal.aborted) abort();
        else signal.addEventListener("abort", abort, { once: true });
      },
      cancel: cleanup,
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  }
  close(): void {
    clearInterval(this.heartbeat);
    for (const client of this.clients) {
      try {
        client.close();
      } catch {}
    }
    this.clients.clear();
  }
}
