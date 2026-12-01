// Adds one thing to app.json: on EAS Build, google-services.json comes from the secret file variable
// GOOGLE_SERVICES_JSON (the file is git-ignored, so EAS would not otherwise receive it). Locally the file
// in this folder is used. See SETUP.md, "Push for the family app".
module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? config.android?.googleServicesFile,
  },
});
