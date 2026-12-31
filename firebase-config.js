// firebase-config.js
// Copy your Firebase web app settings here and enable Realtime Database.
// The dashboard reads numeric sensor distances from /tank1 and /tank2.
const firebaseConfig = {
  apiKey: "AIzaSyD7O9UTv7ORvQbtyL4MHcI5U2dMMCr2HqA",
  authDomain: "water-level-monitoring-208c1.firebaseapp.com",
  databaseURL: "https://water-level-monitoring-208c1-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "water-level-monitoring-208c1",
  storageBucket: "water-level-monitoring-208c1.firebasestorage.app",
  messagingSenderId: "738446791953",
  appId: "1:738446791953:web:3f5ea3f6593704716ce8b0",
  measurementId: "G-QZNJ1HX73X"
};

const firebaseConfigReady = Object.values(firebaseConfig).every(
  (value) => typeof value === "string" && value.trim() !== "" && !value.includes("YOUR_")
);

let database = null;
if (firebaseConfigReady) {
  firebase.initializeApp(firebaseConfig);
  database = firebase.database();
}