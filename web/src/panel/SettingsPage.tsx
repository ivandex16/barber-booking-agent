// /panel/:slug/ajustes — datos de la barbería y su marca (fase 5b): nombre, contacto, redes,
// horario en palabras y tema de colores. Lo ven los clientes en la web de reservas y en WhatsApp.

import { can } from "./permissions";
import { Link, useParams } from "@tanstack/react-router";
import { AtSign, BadgePercent, CalendarClock, Clock, Frame, MapPin, Palette, Phone, Star, Store, UsersRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { UpdateShopProfileBody, type PhotoFrameId, type ShopProfileResponse, type ThemeId } from "@contract";
import { errorText } from "./AuthPages";
import { imagePath } from "../api/panel";
import { useProfile, useSetPromotionsEnabled, useUpdateProfile } from "./hooks";
import { ImagePicker } from "./ImagePicker";
import { WhatsAppCard } from "./WhatsAppCard";
import { MfaCard } from "./MfaCard";
import { FramePicker, ThemePicker } from "./ThemePicker";
import { PageBody, PageHeader, PanelFrame } from "./PanelFrame";
import { cutoffOptions } from "./clientCutoff";
import { Button, Card, ChoiceChips, controlClass, Field, FormError, Skeleton, Toggle } from "./ui";

type Form = {
  name: string;
  about: string;
  address: string;
  mapsUrl: string;
  phone: string;
  whatsapp: string;
  instagram: string;
  tiktok: string;
  hoursNote: string;
  theme: ThemeId;
  photoFrame: PhotoFrameId;
  clientChangeCutoffMin: number;
  askRating: boolean;
};

const toForm = (p: ShopProfileResponse): Form => ({
  name: p.name,
  about: p.about ?? "",
  address: p.address ?? "",
  mapsUrl: p.mapsUrl ?? "",
  phone: p.phone ?? "",
  whatsapp: p.whatsapp ?? "",
  instagram: p.instagram ?? "",
  tiktok: p.tiktok ?? "",
  hoursNote: p.hoursNote ?? "",
  theme: p.theme,
  photoFrame: p.photoFrame,
  clientChangeCutoffMin: p.clientChangeCutoffMin,
  askRating: p.askRating ?? false,
});

function Section({ icon: Icon, title, hint, children }: { icon: typeof Store; title: string; hint?: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-4">
      <header className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-accent-container text-on-accent-container">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-lg font-semibold">{title}</h2>
          {hint && <p className="text-xs text-muted">{hint}</p>}
        </div>
      </header>
      {children}
    </Card>
  );
}

export function SettingsPage() {
  const { slug } = useParams({ from: "/panel/$slug/ajustes" });
  const profile = useProfile(slug);
  const save = useUpdateProfile(slug);
  const promotions = useSetPromotionsEnabled(slug);
  const [form, setForm] = useState<Form>();
  const [error, setError] = useState<string>();

  // El formulario arranca con lo guardado y se reinicia solo si cambias de barbería
  // (subir el logo vuelve a pedir el perfil: no debe borrar lo que estás escribiendo).
  const loaded = useRef<string>(undefined);
  useEffect(() => {
    if (profile.data && loaded.current !== profile.data.slug) {
      loaded.current = profile.data.slug;
      setForm(toForm(profile.data));
    }
  }, [profile.data]);

  return (
    <PanelFrame slug={slug} section="ajustes">
      {({ shop }) => {
        const canEdit = can(shop, "profile.manage");
        if (!profile.data || !form) {
          return (
            <PageBody>
              <PageHeader title="Ajustes" />
              <FormError message={errorText(profile.error)} />
              {profile.isPending && <Skeleton className="h-96" />}
            </PageBody>
          );
        }
        const original = toForm(profile.data);
        const changed = (Object.keys(form) as Array<keyof Form>).filter((k) => form[k] !== original[k]);
        const set = (key: keyof Form) => (e: { target: { value: string } }) => {
          setForm({ ...form, [key]: e.target.value });
        };
        const digits = (key: "phone" | "whatsapp") => (e: { target: { value: string } }) => set(key)({ target: { value: e.target.value.replace(/\D/g, "") } });

        const submit = (e: FormEvent) => {
          e.preventDefault();
          // Solo se manda lo que cambió; el mismo esquema que valida la API.
          const body = UpdateShopProfileBody.safeParse(Object.fromEntries(changed.map((k) => [k, form[k]])));
          if (!body.success) return setError(body.error.issues[0]?.message);
          setError(undefined);
          save.mutate(body.data, {
            onSuccess: (p) => setForm(toForm(p)),
          });
        };

        return (
          <PageBody>
            <PageHeader
              eyebrow="Lo que ven tus clientes en la web de reservas y en WhatsApp"
              title="Ajustes"
              actions={
                canEdit && (
                  <Button type="submit" form="settings" loading={save.isPending} loadingText="Guardando…" disabled={changed.length === 0}>
                    Guardar cambios
                  </Button>
                )
              }
            />
            {!canEdit && <p className="text-sm text-muted">No tienes permiso para cambiar esto. Pídeselo al dueño.</p>}

            <form id="settings" onSubmit={submit} className="grid items-start gap-6 lg:grid-cols-12">
              <fieldset disabled={!canEdit} className="flex flex-col gap-6 lg:col-span-7">
                <Section icon={Store} title="Tu barbería">
                  <div className="flex flex-col gap-2">
                    <span className="text-xs font-medium text-muted">Logo (opcional)</span>
                    <ImagePicker
                      slug={slug}
                      path={imagePath.logo}
                      url={profile.data.logoUrl}
                      name={profile.data.name}
                      shape="square"
                      preset="logo"
                      what="El logo"
                      canEdit={canEdit}
                      hint="Mejor cuadrado y con fondo transparente (PNG). Sale en tu web y en el panel."
                    />
                  </div>
                  <Field label="Nombre" value={form.name} maxLength={60} onChange={set("name")} hint="La primera palabra sale grande y el resto en el color del tema." />
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-muted">Sobre la barbería (opcional)</span>
                    <textarea className={`${controlClass} min-h-20 resize-y`} maxLength={280} value={form.about} onChange={set("about")} placeholder="Barbería clásica en el centro, con café y buena música." />
                    <span className="self-end text-[11px] text-muted tabular-nums">{form.about.length}/280</span>
                  </label>
                </Section>

                <Section icon={MapPin} title="Ubicación" hint="Sale en la confirmación de la cita y en el botón «Ver ubicación» de WhatsApp.">
                  <Field label="Dirección" value={form.address} maxLength={160} onChange={set("address")} placeholder="Calle 30 # 8-15, Getsemaní, Cartagena" />
                  <Field
                    label="Enlace de Google Maps (opcional)"
                    value={form.mapsUrl}
                    maxLength={500}
                    onChange={set("mapsUrl")}
                    placeholder="https://maps.app.goo.gl/…"
                    hint="En Google Maps: busca tu barbería → Compartir → Copiar enlace."
                  />
                </Section>

                <Section icon={Phone} title="Contacto y redes">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Teléfono" inputMode="numeric" maxLength={10} value={form.phone} onChange={digits("phone")} placeholder="6051234567" hint="Celular (3…) o fijo (60…), 10 dígitos." />
                    <Field label="WhatsApp de la barbería" inputMode="numeric" maxLength={10} value={form.whatsapp} onChange={digits("whatsapp")} placeholder="3001234567" />
                    <Field label="Instagram" value={form.instagram} maxLength={31} onChange={set("instagram")} placeholder="@filo.barber" />
                    <Field label="TikTok" value={form.tiktok} maxLength={25} onChange={set("tiktok")} placeholder="@filobarber" />
                  </div>
                </Section>

                <Section icon={Clock} title="Horario en palabras" hint="Como lo diría tu barbería. Si lo dejas vacío, se arma solo con el horario de tus barberos.">
                  <Field label="Horario (opcional)" value={form.hoursNote} maxLength={120} onChange={set("hoursNote")} placeholder={profile.data.hoursNote ? "" : profile.data.hoursText} />
                  {!form.hoursNote && (
                    <p className="text-xs text-muted">
                      Hoy se muestra: <span className="text-text">{profile.data.hoursNote ? "(se armará al guardar)" : profile.data.hoursText}</span>
                    </p>
                  )}
                </Section>

                <Section icon={CalendarClock} title="Cambios de los clientes">
                  <p className="text-sm">¿Hasta cuándo pueden cancelar o cambiar su cita?</p>
                  <ChoiceChips
                    label="Plazo para cancelar o cambiar la cita"
                    options={cutoffOptions(original.clientChangeCutoffMin)}
                    value={[form.clientChangeCutoffMin]}
                    onChange={(next) => {
                      const minutes = next.at(-1);
                      if (minutes !== undefined) setForm({ ...form, clientChangeCutoffMin: minutes });
                    }}
                  />
                </Section>
                {canEdit && (
                  <Section icon={Star} title="Calificaciones" hint="Al cobrar, el cliente recibe por WhatsApp un enlace para calificar de 1 a 5 estrellas.">
                    <div className="flex items-center justify-between gap-3 text-sm font-medium">
                      Pedir calificación
                      <Toggle label="Pedir calificación" checked={form.askRating}
                        onChange={(askRating) => setForm({ ...form, askRating })} />
                    </div>
                  </Section>
                )}
              </fieldset>

              <div className="flex flex-col gap-6 lg:col-span-5">
                <Section icon={Palette} title="Colores de tu web" hint="El tema de la web de reservas. El panel siempre se ve en negro y dorado.">
                  <ThemePicker value={form.theme} onChange={(theme) => setForm({ ...form, theme })} disabled={!canEdit} className="lg:grid-cols-1 xl:grid-cols-2" />
                </Section>

                <Section icon={Frame} title="Marco de la foto" hint="Así se verá la foto de cada barbero al reservar.">
                  <FramePicker theme={form.theme} value={form.photoFrame} onChange={(photoFrame) => setForm({ ...form, photoFrame })} disabled={!canEdit} />
                </Section>

                <Card className="flex flex-col gap-2">
                  <h2 className="flex items-center gap-2 font-semibold">
                    <AtSign className="size-4 text-accent" aria-hidden="true" />
                    Así te ven
                  </h2>
                  <p className="font-heading text-2xl leading-none uppercase">{form.name || "Tu barbería"}</p>
                  {form.about && <p className="text-sm text-muted">{form.about}</p>}
                  <p className="text-sm">📍 {form.address || "Sin dirección"}</p>
                  <p className="text-sm">🕘 {form.hoursNote || profile.data.hoursText}</p>
                  {(form.instagram || form.tiktok) && (
                    <p className="text-sm text-muted">
                      {[form.instagram && `IG @${form.instagram.replace(/^@/, "")}`, form.tiktok && `TikTok @${form.tiktok.replace(/^@/, "")}`].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </Card>

                <FormError message={error} />
                {canEdit && (
                  <Button type="submit" loading={save.isPending} loadingText="Guardando…" disabled={changed.length === 0} className="lg:hidden">
                    Guardar cambios
                  </Button>
                )}
              </div>
            </form>

            {/* Fuera del formulario de arriba: tiene su propio botón y se guarda aparte. */}
            <div className="grid gap-6 lg:grid-cols-12">
              {shop.role === "owner" && <div className="flex flex-col gap-6 lg:col-span-7">
                <Link to="/panel/$slug/equipo" params={{ slug }} className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-border bg-surface p-5 hover:border-accent">
                  <UsersRound className="size-5 text-accent" aria-hidden="true" />
                  <span><strong>Equipo</strong> · Quién entra a tu panel</span>
                </Link>
                <WhatsAppCard slug={slug} canEdit />
                <Section
                  icon={BadgePercent}
                  title="Promociones"
                  hint="Crea descuentos por visitas, cumpleaños, días u horas. Si lo apagas, no se ven promociones ni sugerencias; cobrar sigue igual."
                >
                  <div className="flex items-center justify-between gap-3 text-sm font-medium">
                    Usar promociones
                    <Toggle
                      label="Usar promociones"
                      checked={shop.promotionsEnabled}
                      disabled={!canEdit || promotions.isPending}
                      onChange={(enabled) => promotions.mutate(enabled)}
                    />
                  </div>
                </Section>
              </div>}
              {/* Ajuste de la cuenta (no de la barbería): la verificación en dos pasos es de cada dueño. */}
              <div className="lg:col-span-5">
                <MfaCard />
              </div>
            </div>
          </PageBody>
        );
      }}
    </PanelFrame>
  );
}
