# Benutzerkonten, Einladungen und Sitzungen (Phase 4)

## Betriebsanforderungen

Die Account-API wird zusammen mit dem PostgreSQL-Modul gestartet und ist nur verfügbar, wenn
`DATABASE_URL` gesetzt ist. Vor dem Start:

```sh
npm ci
npm run db:migrate
npm run check
```

In Produktion sind zusätzlich `PUBLIC_APP_URL` und `TOTP_ENCRYPTION_KEY` erforderlich. Öffentliche URLs müssen HTTPS
verwenden. Der Mail-Webhook darf für lokale Entwicklung auf localhost laufen. Die
TOTP-Verschlüsselung verwendet AES-256-GCM; der Schlüssel muss mindestens 32 Bytes Entropie
besitzen, in einem Secret-Store liegen und zusammen mit dem Backup-Wiederherstellungsplan
gesichert werden. Den Wechsel des Schlüssels beschreibt
[Sicherheit und Datenschutz](security.md).

## Erstes Administratorkonto

Solange kein Konto existiert, ist die offene Registrierung gesperrt. Das erste Administratorkonto wird genau einmal über einen
geschützten Betreiberaufruf angelegt:

```sh
BOOTSTRAP_ADMIN_EMAIL=admin@example.invalid \
BOOTSTRAP_ADMIN_NAME=SpaceAdmin \
BOOTSTRAP_ADMIN_PASSWORD='use-a-long-unique-secret-password' \
npm run accounts:bootstrap
```

`DATABASE_URL` muss ebenfalls gesetzt und die Migration zuvor ausgeführt sein. Der Vorgang
schlägt fehl, sobald irgendein Account existiert. Zugangsdaten ausschließlich über die
Prozessumgebung bzw. einen Secret-Store zuführen, niemals in Shell-History, Logs oder Commits
speichern. Bootstrap-Secrets unmittelbar danach entfernen. Der Vorgang protokolliert nur die
Account-ID, niemals das Passwort.

## Offene Registrierung

Unter `/#/register` legt jeder mit E-Mail-Adresse, Spielername und Passwort ein Spielerkonto an und ist
danach sofort angemeldet. Es wird keine Mail verschickt und keine Bestätigung verlangt; das gilt auch,
wenn auf dem Server kein Mailversand eingerichtet ist. Die Adresse bleibt unbestätigt
(`email_verified_at` ist leer), bis jemand einen an sie geschickten Link zum Zurücksetzen des Passworts
benutzt. So bekommt der Inhaber einer Adresse ein Konto zurück, das jemand anderes damit angelegt hat.
Ohne Mailversand lässt sich ein vergessenes Passwort nicht zurücksetzen, deshalb verlangt das Formular
das Passwort zweimal.

Der Spielwert „Neue Konten innerhalb von 24 Stunden“ (Verwaltung, Spielwerte, Server und Fristen)
begrenzt neue Konten, der Startwert ist 100. Mit 0 ist die offene Registrierung geschlossen, Einladungen
gelten weiter. Die Meldung, dass eine Adresse schon ein Konto hat, ist ohne Bestätigungsmail nicht
vermeidbar; das enge Limit für Anfragen erschwert das Durchprobieren.

## Einladungen

Administratoren können über `POST /api/admin/invites` eine Einladung für eine E-Mail-Adresse
und eine Rolle (`player`, `moderator`, `admin`) ausstellen. Ein kryptografisch zufälliger
Einladungstoken wird nur gehasht gespeichert, läuft nach sieben Tagen ab und ist einmalig
einlösbar. Eine neue Einladung widerruft offene Einladungen derselben Adresse. Nach erfolgreicher
E-Mail-Zustellung enthält die Antwort keinen Einladungstoken.

Einladungslinks führen zur Client-Route `/#/invite/accept?token=…`; Passwort-Reset-Links führen zu
`/#/password/reset?token=…`. Die Tokens stehen ausschließlich im einmaligen URL-Fragment und
werden vom Client nicht dauerhaft gespeichert.

Mails gehen über `MAIL_SMTP_URL` mit dem Absender `MAIL_FROM` hinaus, signiert mit `MAIL_DKIM_KEY`; siehe
[Mailversand](release.md#mailversand). Ist kein SMTP-Server eingetragen, dient ein Webhook als Ersatz.

[Benachrichtigungen](alerts.md) kommen als `template` `confirmation-code` oder `notifications` mit `subject` und `text`.
Sonst gilt: Der Mail-Webhook erhält eine JSON-Nachricht mit `to`, `template` (`invite` oder
`password-reset`), `actionUrl` und `expiresAt`. Er wird mit einem Bearer-Token authentifiziert.
Er muss die Nachricht innerhalb von zehn Sekunden mit einem 2xx-Status bestätigen und die URL als vertraulichen Einmal-Link behandeln. Der Server wiederholt fehlgeschlagene Zustellungen nicht automatisch; eine neue Einladung bzw. Reset-Anforderung erzeugt einen neuen Token. Bei
Zustellfehlern wird die gerade erzeugte Einladung bzw. der Reset-Token widerrufen.

`POST /api/auth/register` verlangt E-Mail-Adresse, Spielernamen und Passwort. Mit `inviteToken` muss die
Adresse exakt zur Einladung passen, und das Konto erhält die Rolle der Einladung. Das Passwort muss 12–128 Zeichen enthalten. Eine Einladung bestätigt die
E-Mail-Adresse; es werden nur normalisierte E-Mail-Adresse, Passwort-Hash und der
Spielername gespeichert. E-Mail-Adressen werden niemals über das öffentliche Profil ausgegeben.
Spielernamen sind 3–24 Zeichen lang, eindeutig (case-insensitive) und enthalten nur Buchstaben,
Ziffern, Leerzeichen, Unterstriche oder Bindestriche.

## Anmeldung, Rollen und Sitzungen

`POST /api/auth/login` und `POST /api/auth/logout` verwalten die Anmeldung. Passwörter werden
mit scrypt (N=32768, r=8, p=1, zufälligem Salt) gehasht. Ungültige Anmeldedaten liefern eine
einheitliche Antwort. Credential-Endpunkte besitzen zusätzlich zum globalen API-Limit ein
engmaschigeres IP-basiertes Limit.

Bei erfolgreicher Anmeldung setzt der Server ein zufälliges, nicht erratbares Session-Cookie:
`HttpOnly`, `SameSite=Lax`, `Path=/`; in Produktion zusätzlich `Secure` und den
`__Host-`-Präfix. In PostgreSQL werden ausschließlich SHA-256-Hashes des Session-Tokens und
des CSRF-Tokens gespeichert. Unsichere HTTP-Methoden verlangen den zum aktuellen Session-Token
gehörenden `X-CSRF-Token`. Der CSRF-Token wird im Login-/Registrierungs-JSON einmalig
ausgegeben und vom Client nur im Arbeitsspeicher gehalten.

Mehrere parallele Sitzungen sind ausdrücklich erlaubt. Jede Sitzung ist separat widerrufbar.
Eine Sitzung läuft nach 30 Tagen absolut oder nach sieben Tagen Inaktivität ab; die letzte
Aktivität wird höchstens alle fünf Minuten aktualisiert. Passwortzurücksetzung, Kontosperre und
Kontodeaktivierung widerrufen alle bestehenden Sitzungen. `GET /api/account/me` stellt die
Identität nach Wiederverbindung anhand des Session-Cookies wieder her. `GET
/api/account/sessions` listet aktive Sitzungen; `DELETE /api/account/sessions/revoke` widerruft
eine eigene Sitzung.

Rollen werden serverseitig zu Berechtigungen aufgelöst:

| Rolle     | Berechtigungen                                                              |
| --------- | --------------------------------------------------------------------------- |
| player    | Profil lesen/ändern, eigene Sitzungen lesen/widerrufen                      |
| moderator | Spielerrechte plus Spieler suchen und sperren, Meldungen und Audit bearbeiten |
| admin     | Moderatorrechte plus Einladungen, Rollen, Wirtschaft, Welt und Server       |

Jede geschützte Route verlangt sowohl eine gültige Sitzung als auch die erforderliche
Berechtigung. Kontostatus `active`, `suspended` und `disabled` wird serverseitig geprüft.
Sperrung/Deaktivierung widerruft Sitzungen sofort. Selbstsperrung des aktuell handelnden
Administrators wird verhindert. Moderatoren können weder Administratoren noch andere Moderatoren
sperren. Einzelheiten stehen unter [Adminbereich](administration.md).

## Passwortzurücksetzung

`POST /api/auth/password/forgot` sendet bei aktiven Konten einen 30 Minuten gültigen
Einmal-Link. Die HTTP-Antwort unterscheidet nicht, ob die E-Mail-Adresse existiert.
`POST /api/auth/password/reset` validiert den Token atomar, setzt den neuen scrypt-Hash und
widerruft alle Sitzungen. Reset-Tokens werden nur gehasht gespeichert, frühere offene Tokens
werden bei einer neuen Anforderung ungültig.

## Optionale Zwei-Faktor-Authentifizierung

Die optionale Authenticator-App verwendet TOTP nach RFC 6238 (SHA-1, 6 Stellen, 30 Sekunden,
ein Zeitfenster Toleranz). `POST /api/account/2fa/setup` erzeugt ein neues Secret und eine
otpauth-URL; ein bereits aktiviertes 2FA kann nicht durch erneutes Setup umgangen werden.
`POST /api/account/2fa/enable` verlangt einen gültigen Code und gibt zehn einmalig nutzbare
Recovery-Codes genau einmal zurück. In der Datenbank liegen das TOTP-Secret AES-256-GCM-
verschlüsselt und Recovery-Codes ausschließlich als Hash. Verwendete TOTP-Zeitfenster und
Recovery-Codes werden atomar gegen Replay geschützt. Deaktivierung verlangt Passwort und einen
frischen TOTP-Code.

## Externe Identitätsanbieter und Client-Sicherheit

`src/server/accounts/external.ts` definiert den Adaptervertrag für optionale externe
Identitätsanbieter. Ein konkreter Anbieter wurde in der Roadmap nicht festgelegt; daher wird
keine ungeprüfte OAuth-/OIDC-Implementierung oder Provider-Konfiguration vorgetäuscht. Ein
Adapter muss Signatur, Issuer, Audience, Nonce und verifizierte E-Mail-Adresse prüfen, bevor
eine Kontoverknüpfung möglich ist.

Die Account-API liefert ausschließlich JSON, setzt `nosniff`, `no-referrer`,
`no-store` und eine restriktive Content-Security-Policy. Es gibt keine HTML-Ausgabe und keine
wildcard-CORS-Freigabe. Der spätere Browserclient muss Spielernamen und andere Nutzereingaben
als Text rendern und darf sie nicht ungeprüft als HTML einsetzen. Cookies sind HttpOnly; CSRF
ist für alle authentifizierten schreibenden Requests verpflichtend.

Sicherheitsrelevante Kontoaktionen werden append-only auditiert. Passwörter, Session-/CSRF-
Tokens, Einladungs-/Reset-Tokens, TOTP-Secrets und Recovery-Codes dürfen niemals in Logs oder
Audit-Metadaten erscheinen.

## API-Übersicht

| Methode | Pfad                           | Zweck                                            |
| ------- | ------------------------------ | ------------------------------------------------ |
| POST    | `/api/auth/register`           | Konto anlegen, mit oder ohne Einladung           |
| GET     | `/api/auth/registration`       | Ob die Registrierung ohne Einladung offen ist    |
| POST    | `/api/auth/login`              | Anmelden (bei aktiviertem 2FA mit `totpCode`)    |
| POST    | `/api/auth/logout`             | Aktuelle Sitzung widerrufen                      |
| POST    | `/api/auth/password/forgot`    | Reset-Link anfordern                             |
| POST    | `/api/auth/password/reset`     | Passwort mit Einmal-Token ändern                 |
| POST    | `/api/admin/invites`           | Einladung ausstellen (admin)                     |
| GET     | `/api/account/me`              | Eigenes öffentliches Profil und Rollen laden     |
| PATCH   | `/api/account/profile`         | Spielernamen ändern                              |
| GET     | `/api/account/sessions`        | Eigene aktive Sitzungen anzeigen                 |
| DELETE  | `/api/account/sessions/revoke` | Eigene Sitzung widerrufen                        |
| POST    | `/api/account/2fa/setup`       | TOTP-Einrichtung beginnen                        |
| POST    | `/api/account/2fa/enable`      | TOTP aktivieren und Recovery-Codes erzeugen      |
| POST    | `/api/account/2fa/disable`     | TOTP mit Passwort und frischem Code deaktivieren |
| PATCH   | `/api/admin/accounts/status`   | Konto sperren/aktivieren/deaktivieren, mit Grund |
| GET     | `/api/account/deletion`        | Stand der eigenen Kontolöschung                  |
| POST    | `/api/account/deletion`        | Löschung beantragen (Name, Passwort, 2FA-Code)   |
| DELETE  | `/api/account/deletion`        | Löschung in der Wartefrist zurücknehmen          |

Ablauf, Fristen und Schlüsselwechsel beschreibt [Sicherheit und Datenschutz](security.md).
