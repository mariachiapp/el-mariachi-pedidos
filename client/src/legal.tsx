// Textos legales del restaurante y su página pública.
//
// Este módulo guarda los textos exactos que el cliente acepta al
// registrarse (la hoja «Términos y Política de privacidad» de la app
// los lee de aquí) y el componente de las páginas públicas
// /privacidad y /terminos: documentos sueltos, sin la app y sin
// entrar a ninguna cuenta, para que cualquiera — y Meta, que pide
// la URL pública de la política de privacidad para publicar la app
// de desarrollador de WhatsApp — pueda leerlos con un enlace
// directo. El texto es el mismo en los dos lugares: lo que se lee
// en la página pública es exactamente lo que se acepta en el
// registro.
import { useEffect, useState } from "react";
import {
  LangContext,
  initialLang,
  makeLangApi,
  persistLang,
  type Lang,
} from "./i18n";

// ---------- Términos y Política de privacidad ----------
//
// Los textos legales que el cliente acepta al registrarse (versión
// 2026-11-27, la misma que el servidor guarda con su aceptación).
// Son los textos reales del restaurante: qué datos se guardan, para
// qué se usan y qué derechos tiene el cliente en Québec. Lo que el
// cliente lee aquí es exactamente lo que acepta con la casilla del
// registro.
export const LEGAL_VERSION_LABEL = "2026-11-27";

export const LEGAL_TEXT: Record<
  Lang,
  {
    terms: { h: string; p: string }[];
    privacy: { h: string; p: string }[];
  }
> = {
  es: {
    terms: [
      {
        h: "1. El servicio",
        p: "El Mariachi Pedidos es el servicio de pedidos en línea de Pozoleria El Mariachi (Montréal, Québec, Canadá). Con la app puedes pedir para recoger en nuestras sucursales (8390 boulevard St Michel, 2021 rue Frontenac y 4565 rue Bélanger) o recibir a domicilio en nuestra zona de entrega.",
      },
      {
        h: "2. Tu cuenta",
        p: "Para crear una cuenta necesitas un correo válido, tu nombre, tu teléfono y una contraseña de al menos 8 caracteres. Tus datos deben ser verdaderos y eres responsable de mantener tu contraseña en secreto y de todo lo que se haga con tu cuenta. La cuenta se activa cuando la verificas con el código que te mandamos por SMS.",
      },
      {
        h: "3. Pedidos y precios",
        p: "Todos los precios están en dólares canadienses (CAD) e incluyen el detalle de TPS (5%) y TVQ (9.975%) antes de pagar. El costo de envío a domicilio se calcula por kilómetro y se muestra antes de confirmar. Un pedido se confirma cuando el restaurante lo acepta en cocina; si no podemos prepararlo, te avisamos y no se te cobra (o se te devuelve el cobro).",
      },
      {
        h: "4. Pagos",
        p: "Los pagos con tarjeta los procesa Stripe; nosotros no guardamos el número completo de tu tarjeta. En recogida puedes pagar en línea o al recoger; la entrega a domicilio se paga solo con tarjeta en línea. Las propinas son voluntarias y van sin impuestos.",
      },
      {
        h: "5. Entregas",
        p: "Los tiempos de entrega son estimados. El repartidor puede tomar una foto de la entrega en tu puerta como confirmación. Si algo llega mal o falta algo, puedes reportarlo desde tu pedido en la app y lo resolvemos (reembolso, crédito o envío de lo faltante, según el caso).",
      },
      {
        h: "6. Uso aceptable",
        p: "No puedes usar la app para pedidos falsos o fraudulentos, ni intentar entrar a las áreas del personal (cocina, repartidores, portal), que tienen su propio usuario y contraseña. Podemos suspender una cuenta que incumpla estos términos.",
      },
      {
        h: "7. Responsabilidad y cambios",
        p: "Hacemos lo posible para que la app funcione sin interrupciones, pero no garantizamos que nunca falle. Podemos actualizar estos términos; la versión vigente siempre está en la app y los cambios importantes se avisan. Estos términos se rigen por las leyes de Québec y de Canadá. Contacto: pozoleriaelmariachi@gmail.com, (438) 229-5158 o (514) 979-5528.",
      },
    ],
    privacy: [
      {
        h: "1. Qué datos guardamos",
        p: "Al registrarte y pedir guardamos: tu nombre, correo, teléfono, las direcciones que usas para entrega, tu historial de pedidos y si aceptaste recibir promociones. Tu contraseña se guarda cifrada (nunca en texto claro). Los datos de tu tarjeta los guarda Stripe: nosotros solo vemos la marca y los últimos 4 dígitos.",
      },
      {
        h: "2. Para qué los usamos",
        p: "Usamos tus datos para preparar y entregar tus pedidos, avisarte por SMS cómo va tu pedido, verificar tu cuenta y atender tus quejas. Solo si aceptaste la casilla de promociones, también te mandamos promociones y recordatorios por SMS o correo. Nada más.",
      },
      {
        h: "3. Qué no hacemos",
        p: "No vendemos tus datos ni los compartimos con fines de publicidad de terceros. Solo los reciben quienes hacen funcionar el servicio: Stripe (pagos), Twilio (los SMS) y el personal y el repartidor de tu pedido, que ven tu nombre, teléfono y dirección únicamente para completar esa entrega.",
      },
      {
        h: "4. Tus derechos",
        p: "Puedes ver y corregir tus datos en tu Perfil cuando quieras, retirar tu consentimiento de promociones ahí mismo (con eso sales de los envíos masivos) y pedirnos que borremos tu cuenta y tus datos escribiendo a pozoleriaelmariachi@gmail.com. Atendemos estas solicitudes conforme a la Ley 25 de Québec.",
      },
      {
        h: "5. Seguridad y conservación",
        p: "Las contraseñas y los códigos de verificación se guardan con hash criptográfico y las sesiones vencen solas. Conservamos tu cuenta y tu historial mientras la cuenta exista; si pides borrarla, eliminamos tus datos personales salvo lo que la ley nos obligue a guardar de las ventas (facturación e impuestos).",
      },
      {
        h: "6. Responsable de la privacidad",
        p: "El responsable de tus datos personales es Pozoleria El Mariachi, Montréal, Québec. Escríbenos a pozoleriaelmariachi@gmail.com o llama al (438) 229-5158 para cualquier pregunta sobre tu privacidad.",
      },
    ],
  },
  fr: {
    terms: [
      {
        h: "1. Le service",
        p: "El Mariachi Pedidos est le service de commande en ligne de Pozoleria El Mariachi (Montréal, Québec, Canada). Avec l'app, tu peux commander à récupérer dans nos succursales (8390, boulevard St Michel, 2021, rue Frontenac et 4565, rue Bélanger) ou te faire livrer dans notre zone de livraison.",
      },
      {
        h: "2. Ton compte",
        p: "Pour créer un compte, il te faut un courriel valide, ton nom, ton téléphone et un mot de passe d'au moins 8 caractères. Tes données doivent être vraies et tu es responsable de garder ton mot de passe secret et de tout ce qui se fait avec ton compte. Le compte s'active quand tu le vérifies avec le code envoyé par texto.",
      },
      {
        h: "3. Commandes et prix",
        p: "Tous les prix sont en dollars canadiens (CAD) et montrent le détail de la TPS (5 %) et de la TVQ (9,975 %) avant le paiement. Les frais de livraison se calculent au kilomètre et s'affichent avant la confirmation. Une commande est confirmée quand le restaurant l'accepte en cuisine ; si on ne peut pas la préparer, on t'avertit et on ne te facture pas (ou on te rembourse).",
      },
      {
        h: "4. Paiements",
        p: "Les paiements par carte sont traités par Stripe ; nous ne gardons pas le numéro complet de ta carte. À récupérer, tu peux payer en ligne ou sur place ; la livraison se paie seulement par carte en ligne. Les pourboires sont volontaires et sans taxes.",
      },
      {
        h: "5. Livraisons",
        p: "Les délais de livraison sont des estimations. Le livreur peut prendre une photo de la livraison à ta porte comme confirmation. Si quelque chose arrive mal ou manque, tu peux le signaler depuis ta commande dans l'app et on règle ça (remboursement, crédit ou envoi de ce qui manque, selon le cas).",
      },
      {
        h: "6. Usage acceptable",
        p: "Tu ne peux pas utiliser l'app pour des commandes fausses ou frauduleuses, ni essayer d'entrer dans les sections du personnel (cuisine, livreurs, portail), qui ont leur propre nom d'utilisateur et mot de passe. On peut suspendre un compte qui ne respecte pas ces conditions.",
      },
      {
        h: "7. Responsabilité et changements",
        p: "On fait de notre mieux pour que l'app fonctionne sans interruption, mais on ne garantit pas qu'elle ne tombera jamais en panne. On peut mettre à jour ces conditions ; la version en vigueur est toujours dans l'app et les changements importants sont annoncés. Ces conditions sont régies par les lois du Québec et du Canada. Contact : pozoleriaelmariachi@gmail.com, (438) 229-5158 ou (514) 979-5528.",
      },
    ],
    privacy: [
      {
        h: "1. Quelles données on garde",
        p: "Quand tu t'inscris et commandes, on garde : ton nom, ton courriel, ton téléphone, les adresses que tu utilises pour la livraison, ton historique de commandes et si tu as accepté les promotions. Ton mot de passe est gardé chiffré (jamais en texte clair). Les données de ta carte sont gardées par Stripe : on voit seulement la marque et les 4 derniers chiffres.",
      },
      {
        h: "2. Pourquoi on les utilise",
        p: "On utilise tes données pour préparer et livrer tes commandes, t'aviser par texto de l'état de ta commande, vérifier ton compte et traiter tes plaintes. Seulement si tu as coché la case des promotions, on t'envoie aussi des promotions et des rappels par texto ou courriel. Rien d'autre.",
      },
      {
        h: "3. Ce qu'on ne fait pas",
        p: "On ne vend pas tes données et on ne les partage pas pour la publicité de tiers. Elles sont reçues seulement par ceux qui font fonctionner le service : Stripe (paiements), Twilio (les textos) et le personnel et le livreur de ta commande, qui voient ton nom, ton téléphone et ton adresse uniquement pour compléter cette livraison.",
      },
      {
        h: "4. Tes droits",
        p: "Tu peux voir et corriger tes données dans ton Profil quand tu veux, retirer ton consentement aux promotions au même endroit (tu sors alors des envois massifs) et nous demander de supprimer ton compte et tes données en écrivant à pozoleriaelmariachi@gmail.com. On traite ces demandes selon la Loi 25 du Québec.",
      },
      {
        h: "5. Sécurité et conservation",
        p: "Les mots de passe et les codes de vérification sont gardés avec un hachage cryptographique et les sessions expirent toutes seules. On garde ton compte et ton historique tant que le compte existe ; si tu demandes sa suppression, on efface tes données personnelles sauf ce que la loi nous oblige à garder des ventes (facturation et taxes).",
      },
      {
        h: "6. Responsable de la vie privée",
        p: "Le responsable de tes données personnelles est Pozoleria El Mariachi, Montréal, Québec. Écris-nous à pozoleriaelmariachi@gmail.com ou appelle le (438) 229-5158 pour toute question sur ta vie privée.",
      },
    ],
  },
  en: {
    terms: [
      {
        h: "1. The service",
        p: "El Mariachi Pedidos is the online ordering service of Pozoleria El Mariachi (Montréal, Québec, Canada). With the app you can order for pickup at our branches (8390 boulevard St Michel, 2021 rue Frontenac and 4565 rue Bélanger) or get delivery within our delivery zone.",
      },
      {
        h: "2. Your account",
        p: "To create an account you need a valid email, your name, your phone and a password of at least 8 characters. Your details must be truthful, and you are responsible for keeping your password secret and for everything done with your account. The account activates when you verify it with the code we send you by SMS.",
      },
      {
        h: "3. Orders and prices",
        p: "All prices are in Canadian dollars (CAD) and show the GST (5%) and QST (9.975%) breakdown before you pay. The delivery fee is calculated per kilometre and shown before you confirm. An order is confirmed when the restaurant accepts it in the kitchen; if we can't prepare it, we'll let you know and you won't be charged (or you'll be refunded).",
      },
      {
        h: "4. Payments",
        p: "Card payments are processed by Stripe; we never store your full card number. For pickup you can pay online or at the store; delivery is paid online by card only. Tips are voluntary and untaxed.",
      },
      {
        h: "5. Deliveries",
        p: "Delivery times are estimates. The courier may take a photo of the delivery at your door as confirmation. If something arrives wrong or missing, you can report it from your order in the app and we'll make it right (a refund, a credit, or sending what was missing, as the case may be).",
      },
      {
        h: "6. Acceptable use",
        p: "You may not use the app for fake or fraudulent orders, or try to enter the staff areas (kitchen, couriers, portal), which have their own username and password. We may suspend an account that breaks these terms.",
      },
      {
        h: "7. Liability and changes",
        p: "We do our best to keep the app running without interruptions, but we don't guarantee it will never fail. We may update these terms; the current version is always in the app and important changes will be announced. These terms are governed by the laws of Québec and Canada. Contact: pozoleriaelmariachi@gmail.com, (438) 229-5158 or (514) 979-5528.",
      },
    ],
    privacy: [
      {
        h: "1. What data we keep",
        p: "When you register and order we keep: your name, email, phone, the addresses you use for delivery, your order history, and whether you accepted promotions. Your password is stored hashed (never in plain text). Your card details are kept by Stripe: we only see the brand and the last 4 digits.",
      },
      {
        h: "2. What we use it for",
        p: "We use your data to prepare and deliver your orders, text you updates about your order, verify your account, and handle your complaints. Only if you checked the promotions box do we also send you promotions and reminders by SMS or email. Nothing else.",
      },
      {
        h: "3. What we don't do",
        p: "We don't sell your data or share it for third-party advertising. It only reaches the parties that run the service: Stripe (payments), Twilio (the SMS messages), and the staff and the courier for your order, who see your name, phone and address only to complete that delivery.",
      },
      {
        h: "4. Your rights",
        p: "You can view and correct your details in your Profile anytime, withdraw your promotions consent right there (which removes you from mass mailings), and ask us to delete your account and your data by writing to pozoleriaelmariachi@gmail.com. We handle these requests under Québec's Law 25.",
      },
      {
        h: "5. Security and retention",
        p: "Passwords and verification codes are stored with cryptographic hashing and sessions expire on their own. We keep your account and history while the account exists; if you ask us to delete it, we erase your personal data except what the law requires us to keep from sales (invoicing and taxes).",
      },
      {
        h: "6. Privacy officer",
        p: "The party responsible for your personal data is Pozoleria El Mariachi, Montréal, Québec. Write to pozoleriaelmariachi@gmail.com or call (438) 229-5158 with any privacy question.",
      },
    ],
  },
};

// Página pública de un texto legal (/privacidad o /terminos): un
// documento claro sobre fondo blanco, con el nombre del negocio,
// el título, el texto completo en el idioma elegido (francés por
// defecto, como la app, con su selector FR/EN/ES), el enlace al
// otro texto legal y el regreso a la página principal. Sin cuenta,
// sin menú, sin carrito: solo el documento.
export function LegalPage({ which }: { which: "terms" | "privacy" }) {
  const [lang, setLangState] = useState<Lang>(() => initialLang());
  const changeLang = (next: Lang) => {
    setLangState(next);
    persistLang(next);
  };
  const L = makeLangApi(lang, changeLang);
  const { t } = L;
  const title =
    which === "terms"
      ? t("Términos y condiciones")
      : t("Política de privacidad");
  useEffect(() => {
    document.title = title + " · Mariachi Delivery";
  }, [title]);
  const sections = LEGAL_TEXT[lang][which];
  const otherHref = which === "terms" ? "/privacidad" : "/terminos";
  const otherTitle =
    which === "terms"
      ? t("Política de privacidad")
      : t("Términos y condiciones");
  const langOptions: { id: Lang; label: string }[] = [
    { id: "fr", label: "FR" },
    { id: "en", label: "EN" },
    { id: "es", label: "ES" },
  ];
  return (
    <LangContext.Provider value={L}>
      <div className="min-h-screen bg-white text-[#1a1a1a]">
        <main className="mx-auto w-full max-w-2xl px-5 py-8">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-lg font-bold">Pozolería El Mariachi</p>
              <p className="text-sm text-[#666]">
                Mariachi Delivery · Montréal, Québec
              </p>
            </div>
            <div
              className="flex gap-1"
              role="group"
              aria-label="Language / Langue / Idioma"
            >
              {langOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => changeLang(option.id)}
                  aria-pressed={lang === option.id}
                  className={
                    "min-h-11 rounded-full px-3 text-sm font-semibold " +
                    (lang === option.id
                      ? "bg-black text-white"
                      : "bg-[#f1ece2]")
                  }
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
          <h1 className="mt-6 text-2xl font-bold">{title}</h1>
          <p className="mt-2 text-sm">
            <a href={otherHref} className="font-semibold underline">
              {otherTitle}
            </a>
          </p>
          <div className="mt-6 space-y-5">
            {sections.map((section) => (
              <section key={section.h}>
                <h2 className="font-bold">{section.h}</h2>
                <p className="mt-1 leading-relaxed text-[#333]">
                  {section.p}
                </p>
              </section>
            ))}
          </div>
          <p className="mt-8 text-xs text-[#777]">
            Pozoleria El Mariachi · Montréal, Québec · {LEGAL_VERSION_LABEL}
          </p>
          <p className="mt-6 text-sm">
            <a href="/" className="font-semibold underline">
              ← Mariachi Delivery
            </a>
          </p>
        </main>
      </div>
    </LangContext.Provider>
  );
}
