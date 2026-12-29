export interface ModuleContext {
  provide<T>(token: string, value: T): void;
  resolve<T>(token: string): T;
}

export interface ServerModule {
  name: string;
  register(context: ModuleContext): void | Promise<void>;
  close?(): void | Promise<void>;
}

export class ModuleRegistry implements ModuleContext {
  private readonly services = new Map<string, unknown>();
  private readonly modules: ServerModule[] = [];
  private readonly names = new Set<string>();
  private started = false;

  provide<T>(token: string, value: T): void {
    if (!token.trim()) throw new Error("Service token must not be empty");
    if (this.services.has(token)) {
      throw new Error("Service already registered: " + token);
    }
    this.services.set(token, value);
  }

  resolve<T>(token: string): T {
    if (!this.services.has(token)) {
      throw new Error("Service not registered: " + token);
    }
    return this.services.get(token) as T;
  }

  async register(module: ServerModule): Promise<void> {
    if (!module.name.trim()) throw new Error("Module name must not be empty");
    if (this.started) {
      throw new Error("Cannot register modules after startup");
    }
    if (this.names.has(module.name)) {
      throw new Error("Module already registered: " + module.name);
    }
    this.names.add(module.name);
    const existingTokens = new Set(this.services.keys());
    try {
      await module.register(this);
      this.modules.push(module);
    } catch (error) {
      this.names.delete(module.name);
      for (const token of this.services.keys()) {
        if (!existingTokens.has(token)) this.services.delete(token);
      }
      throw error;
    }
  }

  async start(): Promise<void> {
    if (this.started) throw new Error("Modules already started");
    this.started = true;
  }

  async close(): Promise<void> {
    const errors: unknown[] = [];
    for (const module of [...this.modules].reverse()) {
      try {
        await module.close?.();
      } catch (error) {
        errors.push(error);
      }
    }
    this.modules.length = 0;
    this.names.clear();
    this.services.clear();
    this.started = false;
    if (errors.length > 0) {
      throw new AggregateError(errors, "One or more modules failed to close");
    }
  }
}
