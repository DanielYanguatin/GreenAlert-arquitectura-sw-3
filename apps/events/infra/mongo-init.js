// Solo se aplica al volumen nuevo. El usuario de Events no puede leer la base de Analytics.
db.getSiblingDB('greenalert_events').createUser({
  user: 'events', pwd: process.env.EVENTS_MONGO_PASSWORD,
  roles: [{ role: 'readWrite', db: 'greenalert_events' }],
});
