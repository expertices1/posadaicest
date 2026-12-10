# Foto Booth de Posada ICEST 2026

Cabina fotográfica estática para tomar una foto o encuadrar una imagen del dispositivo con el marco oficial del evento. La cámara se solicita al seleccionar **Tomar fotografía**. Las fotografías se procesan localmente mediante Canvas y se pueden guardar en JPEG o PNG.

## Ejecutar en el equipo

Con Node.js 22 o posterior, ejecuta desde la raíz del proyecto:

```sh
node tests/serve.mjs
```

Abre [http://localhost:4173/posadaicest/](http://localhost:4173/posadaicest/). El servidor de desarrollo usa un subdirectorio como el de GitHub Pages. También puedes servir la raíz con otro servidor HTTP estático. Para acceder a la cámara, abre la página en localhost desde el mismo equipo o en un sitio HTTPS con un certificado válido. Una dirección IP de red local con HTTP puede impedir el acceso a la cámara desde un teléfono.

## Personalizar la campaña

Edita [config/campaign.js](config/campaign.js) para cambiar el nombre del evento y de la aplicación, título, introducción, logotipo, colores, marco, nombre de archivo, formato inicial y calidad JPEG. También puedes editar el texto y hashtag de compartir, habilitar un enlace institucional y activar o desactivar la galería y el temporizador. Usa colores hexadecimales de seis dígitos y rutas relativas a la raíz del proyecto. El encabezado, las acciones y los colores se actualizan desde esta configuración.

- Sustituye [assets/frames/frame.png](assets/frames/frame.png) por el PNG con transparencia. La aplicación lee sus dimensiones y adapta el visor a la proporción.
- Configura `framePreview` para una copia ligera que acelere la primera carga y `frameMobile` para una copia de exportación que reduzca el uso de memoria. Ambas deben ser reducciones proporcionales del mismo PNG. Cuando sustituyas el PNG principal, actualiza las copias o establece ambas opciones en `null`.
- Sustituye [assets/branding/logo.svg](assets/branding/logo.svg) o cambia la ruta `logo`. La plantilla actual trae el marco oficial de Posada ICEST 2026. El PNG original de 4500 × 8000 px se conserva en el recurso principal. Las versiones derivadas miden 900 × 1600 y 2250 × 4000 px.

## Publicar en GitHub Pages

1. Sube los archivos de la aplicación a la rama `main` de [expertices1/posadaicest](https://github.com/expertices1/posadaicest). Incluye `.nojekyll` en la raíz. La copia `Plantilla.png` de trabajo está excluida por `.gitignore`.
2. Abre **Settings → Pages** y selecciona **Deploy from a branch**. Elige `main` y `/(root)`. Guarda los cambios y espera el resultado en **Actions**. [Documentación de GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. Marca **Enforce HTTPS** cuando la opción esté disponible. Abre el enlace publicado en una ventana privada y comprueba que empieza por `https://`. La URL prevista es [https://expertices1.github.io/posadaicest/](https://expertices1.github.io/posadaicest/). [HTTPS en GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site)
4. Para crear el QR, abre la URL publicada en Chrome o Edge, selecciona la opción del navegador para crear un código QR de la página y descarga la imagen. También puedes pegar esa URL en un generador QR local. Escanea una prueba con un teléfono desde la distancia prevista antes de imprimirlo.

## Pruebas automatizadas

```sh
node --test tests/unit.test.mjs
node --test tests/browser.test.mjs
```

La prueba de navegador necesita Chrome o Edge instalado. Si está fuera de su ruta habitual, indica el ejecutable con la variable de entorno `PHOTO_BOOTH_CHROME`.

## Pruebas en Android e iOS

Abre la URL HTTPS en Chrome para Android y Safari en iOS. Repite las comprobaciones en Samsung Internet y en un navegador integrado si el enlace se distribuirá desde redes sociales o mensajería.

| Comprueba | Resultado esperado |
| --- | --- |
| Entrada por URL y QR | Marco visible, página ajustada a la pantalla y cámara inactiva hasta pulsar el botón |
| Permisos y recuperación | Al denegar el permiso aparece una explicación y sigue disponible la galería |
| Cámara y orientación | Frontal y trasera, cambio de lente, modo vertical y horizontal, y liberación de cámara al salir, capturar o pasar a otra app |
| Espejo y encuadre | La frontal refleja la foto antes y después del disparo. El marco conserva la orientación y el recorte coincide al exportar |
| Temporizador | 0, 3, 5 y 10 segundos, números visibles, cancelación, sin disparos dobles |
| Galería | JPEG, PNG, imagen con EXIF de orientación, aviso si HEIC resulta incompatible, arrastre, pellizco, botones y restablecimiento |
| Formatos y guardado | JPEG y PNG abren con sus proporciones. Prueba la descarga y la alternativa **Abrir imagen para guardarla** |
| Compartir y repetir | El menú ofrece las apps disponibles. Cancelarlo conserva el resultado. Al repetir se libera el archivo anterior |
| Campañas y privacidad | Probar un PNG cuadrado y otro horizontal. En la pestaña de red solo deben aparecer recursos estáticos de la aplicación |

## Límites conocidos

- La sesión de fotografía se mantiene en memoria. Cerrar o recargar la página elimina el resultado que aún no hayas guardado.
- El marco de 4500 × 8000 se exporta a tamaño original en equipos con memoria suficiente. En equipos táctiles o que informen hasta 4 GB de memoria se utiliza la copia de 2250 × 4000. Si falla la asignación o codificación, se reintenta a menor resolución. El detalle real de la foto depende de la cámara o del archivo importado.
- El navegador decodifica la orientación original de la galería. La aplicación reduce la imagen para editarla y acepta archivos de hasta 48 MB. La compatibilidad con HEIC y archivos especialmente grandes depende del dispositivo.
- El sistema operativo controla el guardado, los destinos del menú para compartir y los permisos de la cámara. La aplicación ofrece una descarga y un enlace directo al archivo como alternativas.
- El servidor y las pruebas se usan en desarrollo. La aplicación publicada no requiere instalación, compilación, backend, cuentas, almacenamiento externo ni analítica.

## Estructura

- `index.html` y `styles/` contienen las pantallas, el tema, la accesibilidad visual y el diseño adaptable.
- `assets/` y `config/campaign.js` contienen recursos y configuración de campaña.
- `js/app.js` coordina las pantallas mediante `state.js`.
- `js/camera.js`, `compositor.js` e `image-editor.js` gestionan cámara, composición y edición local.
- `js/download.js`, `sharing.js` y `utils.js` preparan archivos, el menú de compartir y las utilidades comunes.
- `tests/` contiene el servidor local y las pruebas automatizadas.
