// Envío de correos (por ahora solo "olvidé mi contraseña"). Todavía no hay proveedor (Resend u otro):
// en desarrollo el correo se escribe en la consola; en producción NO (llevaría un enlace secreto a los logs).

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** a***@gmail.com: para los logs, sin el correo completo. */
export function maskEmail(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  return `${user.slice(0, 1)}***@${domain}`;
}

export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env, log: (line: string) => void = console.info): Mailer {
  return {
    async send(mail) {
      if (env.NODE_ENV === "production") {
        log(`[correo] sin proveedor configurado: no se envió "${mail.subject}" a ${maskEmail(mail.to)}`);
        return;
      }
      log(`[correo] (solo desarrollo) Para: ${mail.to} · Asunto: ${mail.subject}\n${mail.text}`);
    },
  };
}
