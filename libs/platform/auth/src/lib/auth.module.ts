import {
  type DynamicModule,
  type InjectionToken,
  Module,
  type ModuleMetadata,
  type Provider,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import {
  ACTOR_RESOLVER,
  type ActorResolver,
  AUTHENTICATION_CHALLENGE,
  type AuthenticationChallenge,
  REQUEST_AUTHORIZER,
  type RequestAuthorizer,
} from './actor';
import { AuthGuard } from './auth.guard';

export interface AuthModuleOptions {
  /** Par défaut, aucun utilisateur n'est reconnu : toute route non publique répond 401. */
  resolveActor?: ActorResolver;
  /** Par défaut, les rôles seuls décident. */
  authorizeRequest?: RequestAuthorizer;
  /** Par défaut, `Bearer` (RFC 6750). */
  challenge?: AuthenticationChallenge;
}

export interface AuthModuleAsyncOptions {
  imports?: ModuleMetadata['imports'];
  inject?: InjectionToken[];
  useFactory(...args: unknown[]): AuthModuleOptions | Promise<AuthModuleOptions>;
}

const AUTH_OPTIONS = Symbol('AUTH_OPTIONS');

const noActor: ActorResolver = () => undefined;
const rolesOnly: RequestAuthorizer = () => true;
const bearer: AuthenticationChallenge = () => 'Bearer';

/** Tirés des mêmes options, résolues une seule fois. */
const guardProviders: Provider[] = [
  {
    provide: ACTOR_RESOLVER,
    inject: [AUTH_OPTIONS],
    useFactory: ({ resolveActor }: AuthModuleOptions): ActorResolver => resolveActor ?? noActor,
  },
  {
    provide: REQUEST_AUTHORIZER,
    inject: [AUTH_OPTIONS],
    useFactory: ({ authorizeRequest }: AuthModuleOptions): RequestAuthorizer =>
      authorizeRequest ?? rolesOnly,
  },
  {
    provide: AUTHENTICATION_CHALLENGE,
    inject: [AUTH_OPTIONS],
    useFactory: ({ challenge }: AuthModuleOptions): AuthenticationChallenge => challenge ?? bearer,
  },
  { provide: APP_GUARD, useClass: AuthGuard },
];

/** Enregistre `AuthGuard` comme garde globale de l'application. */
@Module({})
export class AuthModule {
  static forRoot(options: AuthModuleOptions = {}): DynamicModule {
    return {
      module: AuthModule,
      providers: [{ provide: AUTH_OPTIONS, useValue: options }, ...guardProviders],
    };
  }

  /** Comme `forRoot`, avec un résolveur construit à partir de dépendances injectées (configuration, horloge). */
  static forRootAsync(options: AuthModuleAsyncOptions): DynamicModule {
    return {
      module: AuthModule,
      imports: options.imports ?? [],
      providers: [
        {
          provide: AUTH_OPTIONS,
          inject: options.inject ?? [],
          useFactory: options.useFactory,
        },
        ...guardProviders,
      ],
    };
  }
}
