export interface ModuleContext { provide<T>(token: string, value: T): void; resolve<T>(token: string): T; }
export interface ServerModule { name: string; register(context: ModuleContext): void | Promise<void>; close?(): void | Promise<void>; }
export class ModuleRegistry implements ModuleContext { private services = new Map<string, unknown>(); private modules: ServerModule[] = []; private names = new Set<string>(); private started = false;
provide<T>(token: string,value:T):void { if(this.services.has(token)) throw new Error('Service already registered: '+token); this.services.set(token,value); }
resolve<T>(token:string):T { if(!this.services.has(token)) throw new Error('Service not registered: '+token); return this.services.get(token) as T; }
async register(module:ServerModule):Promise<void> { if(this.started) throw new Error('Cannot register modules after startup'); if(this.names.has(module.name)) throw new Error('Module already registered: '+module.name); this.names.add(module.name); await module.register(this); this.modules.push(module); }
async start():Promise<void>{this.started=true;} async close():Promise<void>{for(const module of [...this.modules].reverse()) await module.close?.(); this.started=false;} }
