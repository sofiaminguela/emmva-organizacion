import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

export const firebaseConfig = {
  apiKey: "AIzaSyAtjlieT2REGTsRHkQl-UtpAeS0UuMecsI",
  authDomain: "emmva2.firebaseapp.com",
  projectId: "emmva2",
  storageBucket: "emmva2.firebasestorage.app",
  messagingSenderId: "336228959679",
  appId: "1:336228959679:web:cc9a27629c369df195cd0a"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);