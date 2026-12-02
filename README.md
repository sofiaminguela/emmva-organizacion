# Notas & Compases

App de clases de música (3 años, 4–5 años, iniciación a flauta) con calendario mensual, vista semanal y gestión de actividades. HTML/CSS/JS puro, datos en `localStorage`.

## Desplegar en Vercel
1. Sube esta carpeta a un repo de GitHub (o arrastra la carpeta en vercel.com/new → "Deploy").
2. En Vercel: **New Project → Import** → selecciona el repo. No hace falta configurar build command ni output directory (sitio estático).
3. Deploy.

## Local
Abre `index.html` en el navegador, o `npx serve .`

## Sincronizar entre dispositivos (Firebase, gratis)
1. console.firebase.google.com → Crear proyecto (sin Analytics).
2. Compilación → **Authentication** → Comenzar → activa **Correo/contraseña** → pestaña Usuarios → **Agregar usuario** (tu email + contraseña).
3. Compilación → **Firestore Database** → Crear base de datos (modo producción, región europe-west).
4. Firestore → pestaña **Reglas** → pega esto (cambia el email) y Publicar:
```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /emmva/data {
      allow read, write: if request.auth != null && request.auth.token.email == "TU_EMAIL";
    }
  }
}
```
5. Configuración del proyecto (⚙) → Tus apps → **Web (</>)** → copia el objeto `firebaseConfig` en `firebase-config.js` (apiKey, authDomain, projectId, appId).
6. Sube a Vercel. En la cabecera pulsa **☁ Iniciar sesión**. Haz el primer login en el dispositivo que ya tiene los datos.
