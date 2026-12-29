const API = "";

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    credentials: "include",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an invalid response.");
  }

  if (!response.ok) {
    throw new Error(data.error || "Request failed.");
  }

  return data;
}

export const derivApi = {
  session: () =>
    request("/api/session", {
      cache: "no-store",
    }),
  logout: () =>
    request("/api/logout", { method: "POST" }),
  accounts: () => request("/api/deriv/accounts"),
  otp: accountId =>
    request(
      `/api/deriv/accounts/${encodeURIComponent(accountId)}/otp`,
      { method: "POST" }
    ),
  settings: () => request("/api/settings"),
  saveSettings: settings =>
    request("/api/settings", {
      method: "PUT",
      body: JSON.stringify(settings),
    }),
  checkRisk: risk =>
    request("/api/risk/check", {
      method: "POST",
      body: JSON.stringify(risk),
    }),
  trade: trade =>
    request("/api/deriv/trade", {
      method: "POST",
      body: JSON.stringify(trade),
    }),
};

export class DerivSocket {
  constructor(url, onState, onMessage) {
    this.url = url;
    this.onState = onState || (() => {});
    this.onMessage = onMessage || (() => {});
    this.pending = new Map();
    this.subscribers = new Map();
    this.nextId = 1;
    this.closed = false;
  }

  connect() {
    if (this.socket?.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      this.onState("Connecting");
      this.socket = new WebSocket(this.url);

      this.socket.onopen = () => {
        this.onState("Connected");
        resolve();
      };

      this.socket.onmessage = event => {
        let message;

        try {
          message = JSON.parse(event.data);
        } catch {
          this.onMessage({
            error: {
              message: "Deriv returned invalid JSON.",
            },
          });
          return;
        }

        if (message.error) {
          const pending = this.pending.get(
            message.req_id
          );

          if (pending) {
            pending.reject(
              new Error(
                message.error.message ||
                  "Deriv request failed."
              )
            );
            this.pending.delete(message.req_id);
          }

          const subscriber = this.subscribers.get(
            message.req_id
          );
          if (subscriber) {
            subscriber(message);
          }

          this.onMessage(message);
          return;
        }

        const pending = this.pending.get(
          message.req_id
        );

        if (pending) {
          pending.resolve(message);
          this.pending.delete(message.req_id);
        }

        const subscriber = this.subscribers.get(
          message.req_id
        );
        if (subscriber) {
          subscriber(message);
        }

        this.onMessage(message);
      };

      this.socket.onerror = () => {
        this.onState("Error");
        reject(new Error("Deriv WebSocket error."));
      };

      this.socket.onclose = () => {
        this.onState(
          this.closed ? "Disconnected" : "Reconnecting"
        );
        this.rejectAll(
          new Error("Deriv WebSocket closed.")
        );
      };
    });
  }

  request(payload, timeoutMs = 15000) {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      return Promise.reject(
        new Error("Deriv WebSocket is not connected.")
      );
    }

    const req_id = this.nextId++;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(req_id);
        reject(new Error("Deriv request timed out."));
      }, timeoutMs);

      this.pending.set(req_id, {
        resolve: value => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: error => {
          clearTimeout(timer);
          reject(error);
        },
      });

      this.socket.send(
        JSON.stringify({ ...payload, req_id })
      );
    });
  }

  subscribe(payload, onUpdate, timeoutMs = 15000) {
    if (this.socket?.readyState !== WebSocket.OPEN) {
      return Promise.reject(
        new Error("Deriv WebSocket is not connected.")
      );
    }

    const req_id = this.nextId++;
    this.subscribers.set(req_id, onUpdate);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(req_id);
        this.subscribers.delete(req_id);
        reject(new Error("Deriv request timed out."));
      }, timeoutMs);

      this.pending.set(req_id, {
        resolve: value => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: error => {
          clearTimeout(timer);
          this.subscribers.delete(req_id);
          reject(error);
        },
      });

      this.socket.send(
        JSON.stringify({ ...payload, req_id })
      );
    });
  }

  rejectAll(error) {
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
    this.subscribers.clear();
  }

  close() {
    this.closed = true;
    this.rejectAll(
      new Error("Deriv WebSocket closed.")
    );
    this.socket?.close();
  }
}
