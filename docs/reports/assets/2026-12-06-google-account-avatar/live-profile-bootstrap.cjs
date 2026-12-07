const { app } = require('electron')
const { join } = require('node:path')

if (process.platform === 'darwin') {
  app.setActivationPolicy('prohibited')
}
app.setPath('userData', join(__dirname, 'user-data'))

// Load inside the rejection boundary so import failures never become native error dialogs.
Promise.resolve()
  .then(() =>
    require('./live-profile.cjs').verifyLiveProfile(
      process.argv[2],
      process.argv[3] === '--check-dependencies'
    )
  )
  .catch((cause) => {
    console.error(cause)
    app.exit(1)
  })
