/* Public Firebase web config. Firebase web API keys identify the project and are not secrets. */
/* The Netlify deployment is the single backend for REST and realtime polling. */
const netlifyApiHost = 'decentralised-community1.netlify.app';
const isNetlifySite = window.location.hostname === netlifyApiHost
  || window.location.hostname.endsWith(`--${netlifyApiHost}`);

window.COMMUNITY_CONFIG = {
  API_BASE_URL: isNetlifySite ? window.location.origin : `https://${netlifyApiHost}`,
  FIREBASE: {
    apiKey: "AIzaSyA7F5fLCPZgA_YLPlpG3rFzU0O0HVbeSAs",
    authDomain: 'decentralised-community.firebaseapp.com',
    projectId: 'decentralised-community',
    storageBucket: 'decentralised-community.firebasestorage.app',
    messagingSenderId: '1019583166406',
    appId: '1:1019583166406:web:b6de30eaaf0e2c158624c7',
    measurementId: 'G-6XYGKXJ2RB'
  }
};
