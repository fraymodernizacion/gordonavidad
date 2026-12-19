# Despliegue del Gran Gordo

1. En hPanel, crear una aplicación web Node.js e importar el repositorio
   `fraymodernizacion/gordonavidad`, rama `main`. Seleccionar Express, Node.js
   22 y `deploy/hostinger.cjs` como archivo de entrada.
   Los archivos se sirven directamente. `npm run build` solo verifica
   sintaxis para mantener compatible la configuración de compilación de hPanel.
2. Conectar una base MySQL dedicada desde hPanel. La aplicación usa
   `DATABASE_URL` y crea su tabla al iniciar.
3. Configurar `GORDO_WEB_PASSWORD` con una contraseña privada de al menos
   16 caracteres en las variables de entorno. Con HTTPS activo, entrar
   con usuario `operativo` y esa contraseña. Luego indicar el nombre del operador.
4. Antes de iniciar la carga en el sitio nuevo, pausar los puestos locales.
   Exportar con `python3 deploy/exportar-respaldo.py /ruta/respaldo.json`.
   El archivo contiene datos personales y se guarda fuera del repositorio.
5. En el sitio publicado, ir a Dirigentes > Importar registros anteriores,
   elegir ese JSON y confirmar. La importación exige una base vacía.
   Verificar los totales por circuito antes de reanudar las cargas.

El historial del puesto se guarda por pestaña y no se traslada a otro dominio.
Los registros y sus movimientos sí se trasladan con el respaldo.

El CSS, el JavaScript y la imagen del cupón no requieren autenticación.
La página y toda la API sí requieren las credenciales del operativo.
Si Hostinger suspende el proceso por inactividad, Express puede servir la
página y los archivos al arrancar. MySQL se prepara en la primera solicitud
válida a la API. Si un 403 viene de `hcdn`, revisá el CDN en hPanel.
