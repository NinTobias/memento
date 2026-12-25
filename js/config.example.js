// Copy this file to js/config.js (ignored by Git) and enter your own values.
// Everyone who can open the page can read them, so do not reuse a password here.
window.MEMENTO_CONFIG = {
	APPS_SCRIPT_URL: 'YOUR_WEB_APP_URL',
	SECRET: 'YOUR_SECRET',

	// Options in the form and filter; also the group order in the nearby view
	CEMETERIES: ['Westfriedhof', 'Nordfriedhof'],

	// Black marker and initial map center
	HOME: {
		latitude: 48.137154,
		longitude: 11.576124,
		title: 'Treffpunkt',
		text: 'Straße und Hausnummer'
	}
};
