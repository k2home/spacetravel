# ADR-0007: Invite-only-Konten und sichere Sitzungen

- Status: Angenommen
- Datum: 2026-12-29

## Kontext

Phase 4 führt Konten, Einladungseinlösung, Passwortauthentifizierung, Sitzungen und optionale
Zwei-Faktor-Authentifizierung auf Basis des PostgreSQL-Backends ein. Das Produkt bleibt
invite-only; es gibt keine öffentliche Registrierung.

## Entscheidungen

- Konten verwenden normalisierte E-Mail-Adressen und eindeutige Spielernamen. Die Einladung
  bestätigt die E-Mail-Adresse; persönliche Kontodaten bleiben privat.
- Passwörter werden mit scrypt und individuellen zufälligen Salts gehasht. Reset- und
  Einladungstokens sind zufällig, einmalig und nur als SHA-256-Hash persistiert.
- Das erste Administratorkonto wird über einen einmaligen CLI-Bootstrap angelegt, der nur bei
  leerer Accounttabelle funktioniert. Danach entstehen weitere Konten nur über Admin-Einladungen.
- Parallele Sitzungen sind erlaubt und einzeln widerrufbar. Die maximale absolute Lebensdauer
  beträgt 30 Tage, die Inaktivitätsgrenze sieben Tage.
- Session-Cookies sind HttpOnly und SameSite=Lax; in Produktion Secure und __Host-gebunden.
  Alle authentifizierten schreibenden Requests benötigen einen Session-gebundenen CSRF-Token.
- TOTP nach RFC 6238 ist optional. Secrets werden AES-256-GCM-verschlüsselt, Recovery-Codes
  gehasht und Einmalverwendung sowie TOTP-Replay serverseitig atomar durchgesetzt.
- Rollen player, moderator und admin werden serverseitig in explizite Berechtigungen aufgelöst.
  Kontostatusänderungen widerrufen alle Sitzungen.
- E-Mail-Versand erfolgt über einen konfigurierten HTTPS-Webhook. Der Vertrag ist unabhängig
  vom konkreten Mailprovider.
- Externe Identitätsanbieter bleiben optional und erhalten einen expliziten Adaptervertrag;
  ohne Produktentscheidung wird kein konkreter Provider fest verdrahtet.

## Konsequenzen

Der Betrieb benötigt PostgreSQL, einen sicheren Mail-Webhook und einen stabilen
TOTP-Verschlüsselungsschlüssel. Schlüsselrotation und Backup-Aufbewahrung müssen im Betrieb
geplant werden. Konkrete Provider, Account-Löschfristen und der spätere Browserclient bleiben
separate Produkt-/Integrationsschritte.
