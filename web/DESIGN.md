# DESIGN.md — Web de reservas (Filo Barber Club, marca ficticia)

Sistema de diseño de la web de reservas. Toda pantalla nueva usa estos tokens y componentes; ningún color, tamaño o radio se escribe a mano.

- **Tokens en código:** [`src/theme/themes.css`](./src/theme/themes.css) (variables CSS)
- **Lista de temas:** [`src/theme/themes.ts`](./src/theme/themes.ts)
- **Vista previa:** [`theme-preview.html`](./theme-preview.html) (doble clic; no necesita npm)

## Dirección

**Referencia:** la demo de agendamiento por WhatsApp que se analizó el 11 dic 2026 (TikTok @grills_ofi). Se toma su **estructura y sensación**, no su marca, nombre, fotos ni textos.

**Sensación:** barbería urbana, segura, nocturna. Contraste alto, tipografía condensada en mayúsculas y un solo color de acento con mucha presencia.

**Por qué:** la web se abre desde WhatsApp en el celular, en una sola mano y con prisa. Pocos elementos por pantalla, botones grandes abajo (zona del pulgar) y una decisión por paso.

> Nota: la dirección se basa en la demo analizada y en reglas de diseño, no en una comparación con otros sitios reales del sector.

## Color

Cada color tiene un **rol**. Los componentes usan el rol (`var(--accent)`), nunca el valor.

| Token | Rol | Vino (por defecto) |
| --- | --- | --- |
| `--bg` | Fondo de página | `#140d10` |
| `--surface` | Tarjetas, filas, chips | `#21161b` |
| `--surface-raised` | Hover, fondos internos | `#302029` |
| `--border` | Bordes de tarjetas y chips | `#3a2730` |
| `--text` | Texto principal | `#f6eef0` |
| `--text-muted` | Descripciones, etiquetas, duración | `#b9a5ac` |
| `--accent` | Botón principal, selección, paso actual, precios, aro del barbero activo | `#d8466a` |
| `--accent-strong` | Hover del botón principal | `#e45174` |
| `--on-accent` | Texto sobre `--accent` | `#ffffff` |
| `--accent-soft` | Fondo de lo seleccionado (servicio, hora) | acento al 16 % |
| `--hero-gradient` | Degradado del paso 1 (acento → fondo) | — |
| `--on-hero` | Texto sobre la parte alta del degradado | `#ffffff` |
| `--success` | Check de confirmación | `#3ccf7a` |
| `--danger` | Errores (hora tomada, enlace vencido) | `#ff5a5f` |
| `--disabled` | Horas ocupadas (tachadas), botón deshabilitado | `#5b414c` |

**Temas incluidos:** `vino` (por defecto), `bosque`, `violeta`, `rosa`, `acero`, `oro`, `menta`, `electrico`, `clasico` (claro).

**Reglas de contraste (WCAG AA):**

- `--text` y `--text-muted` ≥ 4.5:1 sobre `--bg` y `--surface` en todos los temas (verificado).
- `--on-accent` sobre `--accent`: en `vino` es 4.2:1 y en `electrico` 3.7:1. Alcanza **solo para texto grande en negrita** (≥ 19 px bold). Por eso los botones van a `--text-lg` (20 px) bold y **nunca** se pone texto pequeño sobre el acento.
- El panel "Personalizar" de la vista previa calcula estos contrastes en vivo.

**Cómo cambiar o crear un tema:** ver la sección *Configuración* abajo.

## Tipografía

| Uso | Familia | Tamaño | Notas |
| --- | --- | --- | --- |
| Títulos de paso, nombres, hora | **Anton** (`--font-display`) | 28–80 px | Mayúsculas, interlineado 0.95 (1.05 si hay dos líneas con tildes) |
| Cuerpo, botones, etiquetas | **Inter** (`--font-body`) | 12–20 px | 400 / 500 / 600 / 700 |

Escala: `--text-xs` 12 · `--text-sm` 14 · `--text-base` 16 · `--text-lg` 20 · `--text-xl` 28 · `--text-2xl` 40 · `--text-3xl` 56 · `--text-hero` 80.

- Etiquetas ("PASO 2/4", "MAÑANA"): `--text-xs`, 700, mayúsculas, espaciado 0.12em, `--text-muted`.
- Cuerpo nunca menor a 14 px; inputs a 16 px (evita el zoom automático de iOS).

## Espaciado, forma y profundidad

- **Escala de 4 px:** `--space-1` (4) … `--space-12` (48). Márgenes laterales de pantalla: `--space-5` (20 px).
- **Ancho:** una columna de máximo `--content-max` (30 rem); en escritorio se centra.
- **Radios:** `--radius-sm` 6 (chips de hora, días) · `--radius-md` 12 (tarjetas, botones) · `--radius-lg` 20.
- **Sombras:** `--shadow-card` (tarjetas sobre fondo) y `--shadow-accent` (solo el botón principal y el check).

## Componentes

| Componente | Descripción | Estados |
| --- | --- | --- |
| **Botón principal** | Ancho completo, abajo, texto a la izquierda y flecha a la derecha. Puede incluir el total: "Continuar · $25.000" | hover `--accent-strong` · focus anillo `--text` 3 px · disabled `--disabled` sin sombra · cargando (spinner, texto "Reservando…") |
| **Enlace** | Texto `--accent` 600 ("Cambiar") | focus anillo |
| **Barra de progreso** | Etiqueta "PASO n/4" + barra de 4 px | — |
| **Tarjeta del barbero elegido** | Avatar, etiqueta, nombre en Anton, enlace "Cambiar" | — |
| **Fila de servicio** | Radio, nombre en Anton, precio en acento, descripción y duración en muted | seleccionada: `--accent-soft` + borde acento + se expande con foto |
| **Día** | 7 columnas, día de semana + número | activo: fondo acento · cerrado (lun/dom): opacidad 35 % |
| **Chip de hora** | 3 columnas, agrupados en "Mañana" / "Tarde" | ocupada: tachada `--disabled` · elegida: `--accent-soft` + borde |
| **Selector de barbero** | Fotos redondas con nombre. La elegida crece y lleva un aro de acento | deslizable con el dedo |
| **Pantalla de éxito** | Check en círculo de acento, "¡Listo, {nombre}!", tarjeta-ticket con borde izquierdo acento | — |
| **Avisos de error** | Texto `--danger` + acción ("Elige otra hora", "Pide un enlace nuevo por WhatsApp") | — |

Movimiento: transición entre pasos de `--duration-base` (280 ms) con `--ease-out`; el check de éxito escala de 0.6 a 1. Respetar `prefers-reduced-motion`.

## Marcos de la foto

En Ajustes, la barbería elige el marco de la reserva. La entrada se reproduce al abrir el paso y al cambiar de barbero. El anterior sale durante medio segundo.

| Marco | Aspecto | Entrada | Salida |
| --- | --- | --- | --- |
| Original (arco), por defecto | Arco y nombre vertical | La foto sube y el nombre baja | Se encoge hacia la izquierda |
| Tarjeta | Borde fino y esquinas redondeadas | Gira desde la derecha | Se inclina hacia la izquierda |
| Visor | Cuatro esquinas de acento | Se enfoca y las esquinas se cierran | Se aleja y oscurece |
| Cápsula | Extremos redondos | Se abre desde el centro | Se cierra y se apaga |
| Diagonal | Corte y sombra inclinados | Se descubre desde la izquierda | Se cubre hacia la derecha |
| Contorno | Línea desplazada detrás | La foto cae y la línea llega desde la esquina | Baja y desaparece |
| Boleto | Muescas y línea punteada | Gira como una carta | Gira al otro lado |

Con movimiento reducido solo cambia la opacidad. Se detienen el brillo y el desplazamiento animado.
Con un barbero se oculta el selector. De dos a cuatro se reparten a lo ancho. Desde cinco hay contador y fila desplazable con ajuste al centro.

## Imágenes

### Fotos de barberos (generadas con IA)

Los barberos son **personas ficticias**. Las fotos se generan con IA; nunca fotos de personas reales sin permiso.

Para que las tres se vean del mismo "estudio", usar **el mismo prompt base** y cambiar solo la persona:

```
Retrato editorial de un barbero latino de unos 30 años, [rasgos: pelo, barba, tatuajes],
camisa negra de trabajo, brazos cruzados, sonriendo leve, mirando a cámara,
plano medio desde la cintura, centrado, fondo liso oscuro sin objetos,
luz de estudio lateral suave, alto contraste, fotografía realista, 4:5 vertical.
```

- **Formato de entrega:** `web/public/img/barbers/<id>.webp` (ej. `carlos.webp`), **1080 × 1350** (4:5), < 200 KB.
- **Recorte:** la cabeza en el tercio superior, espacio libre a la izquierda para el nombre vertical.
- **Fondo liso oscuro:** la web pone encima el degradado del tema; un fondo con objetos se ve sucio y no combina con todos los temas.
- Revisar manos, ojos, dientes y texto en la ropa (errores típicos de la IA). Sin logos ni marcas en la ropa.
- Sin fondo transparente por ahora; si luego se quiere recortar la figura, exportar también un PNG sin fondo.

### Fotos de servicios

`web/public/img/services/<id>.webp`, **1200 × 600** (2:1), primer plano del trabajo (máquina, navaja, toalla caliente), mismo tipo de luz. Sin caras reconocibles.

### Iconos

Un solo set: [Lucide](https://lucide.dev) (trazo 2 px). Nada de emojis como iconos en la interfaz.

## Configuración (cambiar el tema)

1. **Probar:** abre `theme-preview.html` y cambia de tema con los botones, o usa `?theme=oro` en la URL.
2. **Crear uno propio:** botón "🎨 Personalizar" → elige colores → revisa que el contraste esté en verde → copia el bloque generado a `themes.css`, cambia `custom` por un nombre y agrégalo a `THEMES` en `themes.ts` (y en la lista del script de la vista previa).
3. **Elegir el de la barbería:** `DEFAULT_THEME` en `themes.ts`, o `VITE_THEME=oro` en el `.env` de la web.
4. En la app, `?theme=...` también funciona para enseñar una variante sin desplegar nada.

## Lo que NO hacer

- Colores, tamaños o radios escritos a mano en un componente.
- Más de un color de acento por pantalla.
- Texto pequeño sobre `--accent`.
- Degradados de texto, efecto vidrio, emojis como iconos.
- Copiar la marca, el nombre, las fotos o los textos de la demo de referencia.
