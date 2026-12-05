# Registro Escolar (Android + Escritorio)

App web instalable (PWA): un solo código que funciona en Android, Windows, Mac y Linux. Los datos se guardan en el propio dispositivo y funciona sin internet.

## Cómo publicarla (una sola vez)
La instalación como app requiere abrirla desde una dirección https. La forma más fácil y gratuita:

1. Entra a https://app.netlify.com/drop (o usa GitHub Pages / Cloudflare Pages).
2. Arrastra la carpeta `registro-escolar` descomprimida.
3. Te da un enlace, por ejemplo `https://algo.netlify.app`.

## Instalar
- **Android:** abre el enlace en Chrome → menú ⋮ → *Instalar aplicación* (o *Agregar a pantalla de inicio*).
- **Escritorio (Windows/Mac):** abre el enlace en Chrome o Edge → icono de instalar en la barra de direcciones → *Instalar*.

## Uso
- **⋮ → Datos generales:** unidad, profesor(a), área y año, una sola vez para todos tus cursos (los que ya tienes y los nuevos). La primera vez que abres la app se piden automáticamente.
- **⋮ → Datos del curso / Nuevo curso:** grado, paralelo, nivel y trimestre. La lista de cursos se ordena sola: Primaria 1° a 6° y luego Secundaria 1° a 6°.
- **Estudiantes:** agrega uno por uno o *Pegar lista* (copia la columna de nombres desde Excel). Marca *Retirado* desde *Editar*.
- **Asistencia:** *+ Fecha*, luego **un toque** en una celda marca ✓ (otro toque lo borra). **Doble toque** abre un panel para elegir **F** (falta), **L** (licencia), **A** (atraso), **B** (banda), ✓ (presente) o borrar. Toca el título de la fecha para cambiarla, marcar todos presentes o eliminarla.
- **Prácticas:** *+ Actividad* (eliges si es práctica o investigación; las prácticas muestran un icono 🖥️ antes del nombre). Un toque en una celda abre abajo un panel compacto con 100, 90, 80, 70, 60, 50 y ⌫ para borrar; activa *Siguiente* para pasar al siguiente estudiante. **Doble toque en una celda** para escribir otra nota directamente en ella: Enter guarda y baja al siguiente estudiante, Esc cancela, y vaciar la celda borra la nota.
- **Estudiante resaltado:** la fila del estudiante que estás marcando o calificando se pinta de amarillo. También se resalta al tocar su nombre. Al calificar, el panel de notas aparece abajo y deja ver la tabla.
- **Ordenar columnas:** botón *Ordenar* en Asistencia y en Prácticas. Mueve cada fecha o actividad con ⤒ ▲ ▼ ⤓ (las fechas ya no se reordenan solas; *Ordenar por fecha* lo hace si lo quieres). El Excel exportado sigue ese orden.
- **Pegar de Excel:** botón *Pegar de Excel* (o Ctrl+V sobre la tabla en computadora). Copia las celdas en Excel y pégalas en el cuadro: empieza en la última celda que tocaste (puedes cambiar estudiante y columna). Si copiaste también N° y nombres, ubica a cada estudiante por nombre aunque el orden sea distinto. En Asistencia reconoce ✓, 1, Sí, P como presente; F falta; L licencia; A atraso; B banda; y 0 como ausente. Muestra una vista previa y *Deshacer pegado* revierte.
- **Nombres en celular vertical:** apellidos arriba y nombres abajo (se toman los 2 primeros apellidos; reconoce DE LA, DEL, etc.). Si algún nombre queda mal separado, escríbelo con coma: `QUISPE, JUAN CARLOS`. En horizontal y en computadora se muestra en una sola línea.
- **Retirados:** se pintan de color #E49EDD y llevan la etiqueta (R) junto al nombre.
- **⋮ → Importar desde Excel (.xlsx):** lee una planilla ya llenada (estudiantes, fechas con ✓/L/B/F/A, actividades y notas, más unidad, profesor, área, grado, paralelo, nivel, trimestre y año) y crea el curso. Reconoce el formato de tu planilla y el que exporta la app. Las actividades con icono de computadora (💻/🖥️) se importan como prácticas y las demás como investigaciones. Si ya existe ese curso, puedes reemplazarlo o crear otro.
- **⋮ → Exportar a Excel:** genera un .xlsx con el formato de tu planilla (una hoja por curso, con nombre como `5° A Sec` o `1° A Prim`).

## Sincronización entre celular y computadora
Ver **SINCRONIZACION.md** (Firebase, gratis, inicio de sesión con Google). Una vez configurada, el icono ☁ de la app muestra el estado.

## Copia manual entre dispositivos
En el dispositivo origen: **⋮ → Copia de seguridad (.json)**. En el destino: **⋮ → Restaurar copia de seguridad**. (Reemplaza los datos de ese dispositivo.)

## Importante
Los datos viven en el navegador de cada dispositivo. Si borras los datos del navegador o desinstalas la app, se pierden: haz copias de seguridad con frecuencia.


## Consulta para estudiantes
`consulta.html`: el estudiante ingresa su RUDE o C.I. y ve actividades realizadas, faltantes y si tiene entrevista. Requiere Firebase y las reglas de SINCRONIZACION.md (sección "Página de consulta"). Registra los códigos en Estudiantes y publica con ⋮ → Publicar consulta de estudiantes.

## Teclado (Asistencia y Prácticas)
- Flechas: mover la celda actual (marcada con un borde). Si hay panel de notas/asistencia abierto, se actualiza a la nueva celda.
- Prácticas: escribir un número empieza a anotar la nota en la celda; Enter / ↓ guarda y baja, ↑ guarda y sube; Supr/Retroceso borra.
- Asistencia: F, L, A, B marcan; Espacio o P = presente ✓; Supr/Retroceso borra; Enter abre el selector.
- Estudiantes: ↑ ↓ resaltan al estudiante anterior/siguiente.

## Imagen de actividad
En Prácticas, toca el encabezado de la actividad → "Imagen de la actividad" → Elegir imagen (se reduce automáticamente). Aparece una miniatura en el encabezado; tócala para verla ampliada.

## Estructura nueva: Asistencia · Notas · Resumen · Estudiantes
- **Asistencia**: igual que antes.
- **Notas**: las actividades se agrupan por dimensión — **Ser (10)**, **Saber (45)**, **Hacer (40)** — más **Autoevaluación (0–5)** y **Extra** (Banda-Olimpiadas y Adicional maestr@, puntos directos). El **% de asistencia** va solo como primera nota del Ser. Al crear/editar una actividad eliges su dimensión.
- **Resumen**: puntos de cada dimensión (promedio de sus notas × peso, redondeado como en tu Excel), Extra, **Promedio final** (suma, máximo 100) y **Situación** (Aprobado desde 51 / Reprobado).
- **Estudiantes**: agregar uno por uno, pegar lista, editar (incluye RUDE y C.I.).
- Importar desde Excel reconoce la planilla con Ser/Saber/Hacer (incluye RUDE, C.I., autoevaluación y extras); Exportar genera la misma estructura.
- Las actividades que ya tenías: las prácticas pasan a **Hacer** y las investigaciones a **Saber** (puedes cambiarlo editando cada actividad).

## Cambios recientes
- Notas del 1 al 50 se ven en rojo (#C00000). La dimensión Ser (asistencia) no se muestra en Notas, pero sigue sumando en el Resumen. La columna Entrevista fue eliminada. La dimensión Autoevaluación se llama **AUTO**.

## Generar el boletín trimestral (desde Resumen)
En la pestaña **Resumen** pulsa **Generar boletín (.xlsx)** (también está en el menú ⋮). Se descarga el Excel del boletín
(mismo formato, logos, gráficos y fórmulas de tu plantilla `4CS_BOL-3T`) con los datos del curso actual:
unidad educativa, maestro, área, curso, gestión, estudiantes (RUDE), puntos Ser / Saber / Hacer / Auto / Extra,
promedio, cualitativo, situación y estado (Efectivo / Retirado). Admite hasta 40 estudiantes.
Al abrirlo en Excel se recalculan las fórmulas y los gráficos.

## Página de consulta: Resumen y notas de 20 puntos
- Las actividades con 1 o 20 puntos (excepto las de tipo Evaluación) se muestran como **Falta** y cuentan como faltantes.
- La consulta muestra el **Promedio anual** (1er, 2do y 3er trimestre, promedio y situación anual; el promedio solo aparece con los 3 trimestres).
- Menú ⋮ → **Consulta: ocultar/mostrar Resumen** activa o desactiva ese bloque. Con la consulta por internet hay que volver a publicar; en red local con carpeta vinculada se actualiza sola.

## Promedio anual
Pestaña **Resumen → Promedio anual**. Con **Subir boletines (.xlsx)** cargas los boletines del 1er y 2do trimestre
(se pueden elegir varios a la vez). El trimestre actual se toma del propio curso (o de otro curso de la app del mismo grado, paralelo, nivel, área y gestión).
Promedio anual = promedio de los 3 trimestres (redondeado); **Aprobado desde 51**. Si falta algún trimestre se muestra "INCOMPLETO".
Los estudiantes se buscan por RUDE o por nombre. Los boletines se guardan en este dispositivo y se incluyen en la copia de seguridad (.json); con ✕ se quitan.

## Orden de columnas en Notas
Acciones → **Orden por numeración** ordena las actividades por el número de su nombre (de menor a mayor; las que no tienen número quedan al final).
La misma acción (**Orden por tipo de actividad**) vuelve al orden anterior: Investigación, Práctica, Evaluación, Extra, Autoevaluación y Promedio final (ASISTENCIA % siempre al inicio).

## Exportar al modelo de registro (asistencia y notas)
Menú ⋮ → **Exportar asistencia y notas (modelo registro .xlsx)**. Genera el archivo con el formato de tu MODEL.xlsx (logo, colores, fórmulas) con los datos del curso actual:
encabezado, estudiantes (RUDE, C.I.), fechas y asistencia (✓ L B F A), actividades por dimensión (Ser, Saber, Hacer), Autoevaluación, Banda-Olimpiadas y Adicional.
Los promedios, la situación y el conteo se calculan con las fórmulas del modelo al abrir en Excel.
Capacidad del modelo: 40 estudiantes · 15 fechas · Ser 5 · Saber 10 · Hacer 13 actividades (si hay más, se recorta y la app avisa).

## Vista dividida (Notas + Resumen)
Botón **◫ Dividir** junto a las pestañas: muestra Notas a la izquierda y el Resumen a la derecha (con el selector Trimestre / Promedio anual).
Al cambiar una nota, el Resumen se actualiza al instante. En pantallas angostas (celular vertical) los paneles se apilan arriba y abajo. Pulsa de nuevo para volver a la vista normal.

## Libretas en PDF (3 por hoja, oficio vertical)
Menú ⋮ → **Exportar libretas (PDF, 3 por hoja)**. Se piden una sola vez los datos de la unidad educativa (código SIE, localidad, distrito, departamento, turno, dependencia, campo de saberes y área) y se elige "este curso" o "todos los cursos".
Cada libreta lleva los tres trimestres, el promedio anual y su valor en letras (se calcula con la misma regla del Promedio anual; si falta un trimestre, el promedio queda en blanco).
Hoja oficio 216 × 330 mm vertical, 3 libretas por hoja centradas, con línea punteada para recortar. No incluye el código QR oficial del modelo.
