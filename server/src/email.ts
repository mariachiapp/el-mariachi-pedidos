// Correo transaccional con Brevo: manda el código de 6 dígitos
// para entrar o crear cuenta con el correo (inicio de sesión sin
// contraseña). Es el único correo que manda la app; los avisos de
// pedidos siguen saliendo por SMS con Twilio como siempre.
//
// La configuración vive SOLO en variables de entorno del servidor:
//   BREVO_API_KEY        la clave de API de la cuenta de Brevo
//   EMAIL_FROM_ADDRESS   remitente verificado en Brevo
//                        (por defecto pozoleriaelmariachi@gmail.com)
//   EMAIL_FROM_NAME      nombre del remitente (por defecto
//                        «El Mariachi»)
//   BREVO_API_URL        dirección de la API (solo se cambia para
//                        pruebas; por defecto la de Brevo)
//
// Sin BREVO_API_KEY no hay forma de mandar el código: las acciones
// de entrada por correo lo dicen con un error claro y específico, y
// el resto de la app (pedidos, invitados, personal) no se toca.

import { translate, type Lang } from "./i18n";

export interface BrevoConfig {
  apiKey: string;
  fromAddress: string;
  fromName: string;
  apiUrl: string;
}

export function brevoConfigFromEnv(): BrevoConfig | null {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    fromAddress:
      process.env.EMAIL_FROM_ADDRESS?.trim() ||
      "pozoleriaelmariachi@gmail.com",
    fromName: process.env.EMAIL_FROM_NAME?.trim() || "El Mariachi",
    apiUrl:
      process.env.BREVO_API_URL?.trim() ||
      "https://api.brevo.com/v3/smtp/email",
  };
}

// Manda el correo con el código de entrada en el idioma que el
// cliente eligió en la app. Devuelve true solo si Brevo aceptó el
// envío (HTTP 2xx); cualquier fallo se anota en el registro del
// servidor y devuelve false, nunca lanza.
export async function sendLoginCodeEmail(args: {
  config: BrevoConfig;
  to: string;
  code: string;
  lang: Lang;
}): Promise<boolean> {
  const { config, to, code, lang } = args;  const subject = translate(
    lang,
    "Tu código de El Mariachi es {code}",
    { code },
  );
  const intro = translate(
    lang,
    "Usa este código para entrar a tu cuenta de El Mariachi:",
  );
  const validity = translate(
    lang,
    "El código vence en 10 minutos. Si no pediste este código, ignora este correo: nadie puede entrar a tu cuenta sin él.",
  );
  const textContent = `${intro}\n\n${code}\n\n${validity}\n`;
  const htmlContent =
    `<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;max-width:480px;margin:0 auto;padding:24px">` +
    `<p style="font-size:20px;font-weight:bold;margin:0 0 16px">El Mariachi</p>` +
    `<p style="font-size:15px;margin:0 0 16px">${intro}</p>` +
    `<p style="font-size:34px;font-weight:bold;letter-spacing:8px;text-align:center;margin:24px 0">${code}</p>` +
    `<p style="font-size:13px;color:#555;margin:0">${validity}</p>` +
    `</div>`;
  try {
    const response = await fetch(config.apiUrl, {
      method: "POST",
      headers: {
        "api-key": config.apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { email: config.fromAddress, name: config.fromName },
        to: [{ email: to }],
        subject,
        textContent,
        htmlContent,
      }),
    });
    if (!response.ok) {
      console.error(
        "[correo] Brevo rechazó el envío del código:",
        response.status,
        await response.text().catch(() => ""),
      );
      return false;
    }
    return true;
  } catch (error) {
    console.error(
      "[correo] Error de red al mandar el código por Brevo:",
      error,
    );
    return false;
  }
}

// Manda un correo con archivos adjuntos por la misma cuenta de
// Brevo: lo usa el relevé mensual (los PDF del mes para el dueño y
// su contadora). Devuelve true solo si Brevo aceptó el envío
// (HTTP 2xx); cualquier fallo se anota y devuelve false, nunca
// lanza: el relevé existe en el Portal aunque el correo falle.
export async function sendBrevoEmailWithAttachments(args: {
  config: BrevoConfig;
  to: string[];
  subject: string;
  textContent: string;
  attachments: { name: string; contentBase64: string }[];
}): Promise<boolean> {
  const { config, to, subject, textContent, attachments } = args;
  if (to.length === 0) return false;
  try {
    const response = await fetch(config.apiUrl, {
      method: "POST",
      headers: {
        "api-key": config.apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { email: config.fromAddress, name: config.fromName },
        to: to.map((email) => ({ email })),
        subject,
        textContent,
        attachment: attachments.map((file) => ({
          name: file.name,
          content: file.contentBase64,
        })),
      }),
    });
    if (!response.ok) {
      console.error(
        "[correo] Brevo rechazó el envío con adjuntos:",
        response.status,
        await response.text().catch(() => ""),
      );
      return false;
    }
    return true;
  } catch (error) {
    console.error(
      "[correo] Error de red al mandar el correo con adjuntos por Brevo:",
      error,
    );
    return false;
  }
}
