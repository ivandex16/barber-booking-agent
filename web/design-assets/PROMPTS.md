# Prompts de las imágenes (generadas con ChatGPT, 13 dic 2026)

Personas **ficticias**. Originales (PNG) en `originales/` (fuera de Git); en la web van las `.webp` de `web/public/img/`.

Proceso: generar los 3 barberos en la misma conversación (mismo estilo) → descargar PNG → recortar (barberos 4:5 desde arriba, servicios 2:1) → WebP 1080×1350 / 1200×600, calidad 82, < 200 KB.

| Archivo | Recorte usado |
| --- | --- |
| `barbers/*.webp` | ancho completo, desde arriba (la cabeza queda arriba) |
| `services/corte.webp` | franja 2:1 casi arriba (5 %) para ver la máquina y la nuca |
| `services/barba.webp` | franja centrada |
| `services/corte-barba.webp` | franja un poco arriba del centro (45 %) |

## Barberos (vertical)

**Carlos — Fades y color**

```
Retrato editorial fotográfico realista de un barbero ficticio colombiano de unos 28 años, afrocolombiano, con un fade alto muy limpio y la parte de arriba del cabello teñida de rubio platino, barba corta perfectamente perfilada, tatuajes finos en los antebrazos. Viste una camisa negra lisa de trabajo, sin logos ni texto. Brazos cruzados, sonrisa amplia y segura, mirando a cámara.
Plano medio desde la cintura, vertical. La cabeza en el tercio superior de la imagen y la figura ligeramente a la derecha, dejando espacio libre a la izquierda.
Fondo liso gris carbón muy oscuro, sin objetos ni degradados de color. Luz de estudio lateral suave desde la derecha, alto contraste, sombras profundas, tonos neutros (sin tintes naranjas ni azules). Fotografía de alta calidad, sin texto, sin marcas de agua. Persona ficticia, que no se parezca a ninguna celebridad.
```

**Andrés — Barba y afeitado**

```
Retrato editorial fotográfico realista de un barbero ficticio colombiano de unos 35 años, piel trigueña, con una barba poblada larga y muy bien cuidada, perfilada con precisión, y el cabello oscuro peinado hacia atrás con pomada. Viste una camisa negra lisa de trabajo, sin logos ni texto. Brazos cruzados, expresión tranquila y amable con una sonrisa leve, mirando a cámara.
Plano medio desde la cintura, vertical. La cabeza en el tercio superior de la imagen y la figura ligeramente a la derecha, dejando espacio libre a la izquierda.
Mismo estilo fotográfico que la imagen anterior: fondo liso gris carbón muy oscuro sin objetos, luz de estudio lateral suave desde la derecha, alto contraste, tonos neutros. Sin texto, sin marcas de agua. Persona ficticia, que no se parezca a ninguna celebridad.
```

**Luis — Cortes clásicos**

```
Retrato editorial fotográfico realista de un barbero ficticio colombiano de unos 45 años, piel clara bronceada, cabello corto con corte clásico de raya al lado y canas en las sienes, bigote cuidado y barba de pocos días. Viste una camisa negra lisa de trabajo, sin logos ni texto. Brazos cruzados, sonrisa serena y experimentada, mirando a cámara.
Plano medio desde la cintura, vertical. La cabeza en el tercio superior de la imagen y la figura ligeramente a la derecha, dejando espacio libre a la izquierda.
Mismo estilo fotográfico que las imágenes anteriores: fondo liso gris carbón muy oscuro sin objetos, luz de estudio lateral suave desde la derecha, alto contraste, tonos neutros. Sin texto, sin marcas de agua. Persona ficticia, que no se parezca a ninguna celebridad.
```

## Servicios (horizontal)

**Corte**

```
Fotografía realista en primer plano, horizontal, de un barbero haciendo un degradado con máquina en la nuca de un cliente. Se ven las manos del barbero, la máquina y el cabello recién degradado con transición limpia. No se ven caras. Fondo oscuro desenfocado, luz de estudio lateral cálida pero neutra, alto contraste, detalle nítido del cabello. Lo importante centrado en la franja media de la imagen. Sin texto, sin logos en la máquina, sin marcas de agua.
```

**Barba**

```
Fotografía realista en primer plano, horizontal, de un barbero perfilando la barba de un cliente con navaja recta, con una toalla caliente blanca sobre el hombro y un poco de vapor. Se ve solo la parte baja del rostro (mentón, barba y cuello) y las manos del barbero; no se ven los ojos. Fondo oscuro desenfocado, luz de estudio lateral suave, alto contraste, tonos neutros. Lo importante centrado en la franja media de la imagen. Sin texto, sin logos, sin marcas de agua.
```

**Corte + barba**

```
Fotografía realista, horizontal, de perfil lateral de un cliente en una barbería con el corte y la barba recién terminados: degradado limpio en el lateral y barba perfectamente perfilada. Encuadre desde la oreja hasta el mentón, sin mostrar los ojos. Las manos del barbero dan el último toque con tijera y peine. Fondo oscuro desenfocado, luz de estudio lateral suave, alto contraste, tonos neutros. Lo importante centrado en la franja media de la imagen. Sin texto, sin logos, sin marcas de agua.
```
