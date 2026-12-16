# Accesos de Google y Apple para el ingreso del comprador

Para: quien administra las cuentas de Google Cloud y Apple Developer de FastPay. No pegues claves en este archivo, en el chat ni en el repo: van solo en el archivo de entorno de la API en el servidor.

## Direcciones de retorno
Se registra una por cada dirección donde se puede ingresar. Tienen que ser idénticas, sin barra al final.

| Entorno | Google | Apple |
|---|---|---|
| Producción | `https://app.fastpay.com.bo/api/v1/account/oauth/google/callback` | `https://app.fastpay.com.bo/api/v1/account/oauth/apple/callback` |
| Producción (www) | `https://www.fastpay.com.bo/api/v1/account/oauth/google/callback` | `https://www.fastpay.com.bo/api/v1/account/oauth/apple/callback` |
| Staging | la misma ruta con la dirección de staging | la misma ruta con la dirección de staging |

La API ofrece Google y Apple solo en las direcciones de `FLASH_CUSTOMER_URL` y `FLASH_ALLOWED_ORIGINS`. Si una de esas no está registrada en el proveedor, el ingreso fallará ahí.

En staging, Apple vuelve con un envío `POST` sin la sesión de Cloudflare Access. Por eso esa dirección exacta necesita dos excepciones: una aplicación de Access con la política **Bypass** y la regla de `deploy/staging/nginx-staging.conf`.

## Google
1. Entra a Google Cloud Console con el proyecto de FastPay.
2. En la pantalla de consentimiento de OAuth: tipo externo, nombre FastPay, correo de soporte, logo, dominio `fastpay.com.bo` y los enlaces a `/privacidad` y `/terminos`. Permisos: solo `openid`, `email` y `profile`.
3. Crea una credencial: ID de cliente de OAuth, tipo **Aplicación web**. Usa una nueva, no la de YouTube.
4. Agrega las direcciones de retorno de la tabla.
5. Guarda el ID y el secreto en el servidor.
6. Publica la aplicación. Mientras esté «En pruebas», solo entran los correos que agregues a mano.

## Apple
Hace falta la cuenta de Apple Developer con la que se publican las apps.
1. En el App ID de la app de clientes, activa **Sign in with Apple**.
2. Crea un **Services ID**, por ejemplo `bo.com.fastpay.web`. Actívale Sign in with Apple y elige como principal el App ID de la app de clientes: así la misma persona es la misma cuenta en la web y en la app.
3. Registra los dominios y las direcciones de retorno de la tabla.
4. Crea una **Key** con Sign in with Apple y descarga el archivo `.p8`. Solo se puede descargar una vez.
5. En el servicio de correo privado de Apple, registra el dominio y el remitente de FastPay, para que lleguen los avisos a quien oculta su correo.

## Variables de la API

| Variable | Qué es |
|---|---|
| `GOOGLE_LOGIN_CLIENT_ID`, `GOOGLE_LOGIN_CLIENT_SECRET` | Credencial web de Google |
| `APPLE_CLIENT_ID` | El Services ID |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID` | Identificadores del equipo y de la clave |
| `APPLE_PRIVATE_KEY` | El archivo `.p8` en base64, en una sola línea |
| `CUSTOMER_OAUTH_TOKEN_KEY` | 32 bytes en base64, para cifrar el token de Apple |
| `CUSTOMER_OAUTH_PROVIDER` | `simulated` reemplaza a los dos con una página de prueba. Solo local y staging |

- Cada proveedor aparece cuando están sus variables.
- Los dos necesitan el código al celular: sin `CUSTOMER_CODE_PROVIDER` no se muestran.
- Con Google en la app de iPhone hay que ofrecer también Apple (Guideline 4.8).

## Twilio (código por SMS)
1. Crea la cuenta en twilio.com y carga saldo: la cuenta de prueba solo envía a números verificados y agrega un texto de Twilio.
2. En **Messaging → Settings → Geo permissions**, deja marcado solo **Bolivia**.
3. En **Messaging → Services**, crea el servicio `FastPay códigos` y agrégale un remitente: el nombre `FastPay` (Alpha Sender) o un número comprado.
4. Anota el **Account SID** (`AC…`), el **Auth Token** y el **Messaging Service SID** (`MG…`). En staging se cargan con `sudo /opt/fastpay/staging-v1/set-sms-login.sh`.

| Variable | Valor |
|---|---|
| `CUSTOMER_CODE_PROVIDER` | `sms` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | La cuenta |
| `TWILIO_MESSAGING_SERVICE_SID` | El servicio; o `TWILIO_FROM` con un número |
| `CUSTOMER_CODE_DAILY_SMS` | Tope de SMS en 24 horas. Por omisión, 300 |
