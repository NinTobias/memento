// Sample data for the demo. All people, dates and graves are fictional.
(function () {
	const FIELDS = ['anrede', 'vorname', 'nachname', 'spitzname', 'geboren', 'gestorben', 'beitritt',
		'friedhof', 'abteil', 'feld', 'reihe', 'nummer', 'latitude', 'longitude', 'vita'];

	// One anniversary always falls on today so that the "Memento des Tages" card shows up
	const now = new Date();
	const today = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

	const WEST = 'Westfriedhof', NORD = 'Nordfriedhof';
	const rows = [
		['Dr.', 'Albrecht', 'Tannhuber', 'Kompass', '1902-03-14', `1976-${today}`, '1921-11-05', WEST, 'A', 3, 2, 14, 48.17152, 11.52221, 'Arzt und begeisterter Bergsteiger. Leitete viele Jahre die Wanderungen des Vereins und zeichnete die Karten dafür selbst.'],
		['', 'Leonore', 'Birkenfels', 'Lerche', '1911-06-02', '1994-10-19', '1933', WEST, 'A', 3, 4, 7, 48.17185, 11.52272, 'Musiklehrerin. Gründete den Chor und leitete ihn bis ins hohe Alter.'],
		['', 'Konrad', 'Achtermeyer', '', '1898', '1961', '', WEST, 'A', 5, 1, 3, 48.17128, 11.52175, ''],
		['Prof.', 'Hedwig', 'Sommerland', 'Atlas', '1920-01-27', '2005-08-08', '1946-05-12', WEST, 'B', 1, 6, 22, 48.17104, 11.52338, 'Geografin. Schrieb mehrere Bücher über die Alpenflüsse.'],
		['', 'Emil', 'Rautenstock', 'Funke', '1907-09-30', '1983-02-11', '1928', WEST, 'B', 2, 3, 9, 48.17071, 11.52297, 'Elektromeister, reparierte ehrenamtlich alles, was einen Stecker hatte.'],
		['', 'Wilhelmine', 'Karstedt', '', '1915-12-05', '1999-04-23', '1950', WEST, 'B', 2, 5, 1, 48.17059, 11.52236, ''],
		['', 'Ludwig', 'Ohnesorg-Pfeil', 'Feder', '1889-07-18', '1958-11-30', '1910', WEST, 'C', 4, 1, 18, 48.17212, 11.52156, 'Journalist und erster Schriftführer.'],
		['', 'Gustav', 'Wiesenbrunn', '', '1925-05-09', '2011-01-16', '1952-10-04', WEST, 'C', 4, 2, 5, 48.17241, 11.52209, ''],
		['Dr.', 'Mathilde', 'Eichengrund', 'Komet', '1930-08-21', '2016-12-02', '1955', WEST, 'C', 6, '', '', 48.17260, 11.52264, 'Astronomin. Die öffentlichen Sternabende gehen auf sie zurück.'],
		['', 'Otto', 'Flusskamp', 'Anker', '1904-02-12', '1970-06-25', '1925', WEST, 'D', 1, 1, 11, 48.17026, 11.52188, 'Schiffsbauer aus Passau.'],
		['', 'Rosalie', 'Grünwinkel', '', '1918', '2003-09-14', '', WEST, 'D', 1, 3, 2, 48.17037, 11.52351, ''],
		['', 'Friedrich', 'Abendschein', 'Uhu', '1893-10-10', '1967-03-03', '1919-02-22', WEST, 'D', 2, 2, 6, 48.17089, 11.52132, 'Nachtwächter, später Archivar.'],
		['', 'Johanna', 'Silberbach', 'Palette', '1922-04-17', '2008-07-07', '1949', NORD, '12', 2, 1, 40, 48.17480, 11.60250, 'Malerin und Bühnenbildnerin.'],
		['', 'Heinrich', 'Moosgruber', '', '1900-11-11', '1979-05-20', '1922', NORD, '12', 3, 7, 8, 48.17515, 11.60310, ''],
		['Dr.', 'Clemens', 'Falkenried', 'Paragraf', '1913-01-06', '1990-12-24', '1935-06-01', NORD, '27', 1, 4, 16, 48.17442, 11.60360, 'Jurist, verfasste die Satzung.'],
		['', 'Theodor', 'Hagenlocher', '', '1885', '1949', '1906', NORD, '', '', '', '', null, null, '']
	];

	const graves = rows.map((row, i) => ({
		id: `demo-${i + 1}`,
		...Object.fromEntries(FIELDS.map((field, j) => [field, row[j]])),
		bildData: '',
		aufgeloest: '',
		updatedAt: '2026-01-15T10:00:00Z'
	}));
	graves[0].bildData = 'img/demo-grab.svg';
	graves[3].bildData = 'img/demo-grab.svg';
	graves[15].aufgeloest = 'ja';

	window.MEMENTO_DEMO = {
		config: {
			CEMETERIES: [WEST, NORD],
			HOME: { latitude: 48.137154, longitude: 11.576124, title: 'Treffpunkt', text: 'Beispielort für die Demo' }
		},
		graves
	};
})();
