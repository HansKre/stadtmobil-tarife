import type {
	TariffDefinition,
	TieredKilometerRate,
	VehicleClassInfo,
} from "./types";

export const TARIFF_SOURCE = {
	label: "stadtmobil Stuttgart Preise & Tarife für Privatkunden",
	url: "https://stuttgart.stadtmobil.de/privatkunden/preise-tarife/",
	validSince: "01.01.2027",
};

export const VEHICLE_CLASSES: VehicleClassInfo[] = [
	{
		code: "S",
		label: "S: shorty (Freefloating)",
		description: "shorty (Freefloating)",
	},
	{ code: "A", label: "A: Mini", description: "Mini" },
	{
		code: "B",
		label: "B: Kleinwagen / Kastenwagen",
		description: "Kleinwagen, Kastenwagen",
	},
	{
		code: "C",
		label: "C: Kombi",
		description: "Kombi",
	},
	{
		code: "D",
		label: "D: Exklusiv",
		description: "Exklusiv",
	},
	{
		code: "F",
		label: "F: Kleinbus / Transporter",
		description: "Kleinbus, Transporter",
	},
];

export const TARIFFS: TariffDefinition[] = [
	{
		id: "shorty",
		name: "Shorty",
		description:
			"Für spontane kurze Fahrten mit shorty-Fahrzeugen in Stuttgart.",
		baseCosts: { admissionFee: 0, monthly: { individual: 0 } },
		notes: [
			"Reservierung 15 Minuten möglich.",
			"Fahrzeuge müssen in der shorty-Zone (Bediengebiet) zurückgestellt werden.",
			"Wechsel von Tarif Shorty in einen anderen stadtmobil-Tarif 30,00 €.",
			"Keine Quernutzungsmöglichkeit.",
		],
		rates: shortyOnlyRates(
			shortyTime(0.5, 0.7, 2.4, 31, 170),
			kilometerTiers(0.37, 0.35, 0.32),
		),
	},
	{
		id: "classic",
		name: "Classic",
		description:
			"Für Normalfahrer:innen; rechnet sich ab etwa 2-3 Fahrten im Monat.",
		baseCosts: {
			admissionFee: 60,
			monthly: { individual: 9.5, household: 15 },
			notes: [
				"Ein Haushalt kann aus bis zu drei Personen bestehen. Inklusive zwei Zugangskarten (10,00 € pro weitere Karte).",
			],
		},
		crossUseBillingTariffId: "basic",
		notes: [
			"Gilt für Fahrten mit Fahrzeugen der stadtmobil carsharing AG, Stuttgart.",
			"Fahrten im Quernutzungspool werden mit den Fahrtkosten des Tarif Basic abgerechnet.",
			"Der Langstrecken-Tarif (ab 301 km) gilt nur für Fahrzeuge der stadtmobil carsharing AG, Stuttgart.",
		],
		rates: {
			S: {
				time: shortyTime(0.45, 0.4, 2.2, 26, 155),
				kilometers: kilometerTiers(0.33, 0.31, 0.28),
			},
			A: {
				time: durationTieredTime(0.4, 2.2, 26, 155),
				kilometers: kilometerTiers(0.33, 0.31, 0.28),
			},
			B: {
				time: durationTieredTime(0.6, 2.8, 30, 180),
				kilometers: kilometerTiers(0.35, 0.33, 0.3),
			},
			C: {
				time: durationTieredTime(1.2, 3.4, 37, 195),
				kilometers: kilometerTiers(0.38, 0.36, 0.33),
			},
			D: {
				time: durationTieredTime(1.7, 4.2, 43, 255),
				kilometers: kilometerTiers(0.42, 0.4, 0.37),
			},
			F: {
				time: durationTieredTime(2.8, 5.1, 52, 295),
				kilometers: kilometerTiers(0.45, 0.43, 0.4),
			},
		},
	},
	{
		id: "basic",
		name: "Basic",
		description:
			"Ideal für Kund:innen, die nur ein- bis zweimal pro Monat ein stadtmobil-Fahrzeug benötigen.",
		baseCosts: { admissionFee: 60, monthly: { individual: 4 } },
		notes: [
			"Der Langstrecken-Tarif (ab 301 km) gilt nur für Fahrzeuge der stadtmobil carsharing AG, Stuttgart (nicht bei Quernutzung).",
		],
		rates: {
			S: {
				time: shortyTime(0.5, 0.7, 2.4, 31, 170),
				kilometers: kilometerTiers(0.37, 0.35, 0.32),
			},
			A: {
				time: durationTieredTime(0.7, 2.4, 31, 170),
				kilometers: kilometerTiers(0.37, 0.35, 0.32),
			},
			B: {
				time: durationTieredTime(1.1, 3.3, 35, 195),
				kilometers: kilometerTiers(0.39, 0.37, 0.34),
			},
			C: {
				time: durationTieredTime(1.6, 4.0, 43, 210),
				kilometers: kilometerTiers(0.42, 0.4, 0.37),
			},
			D: {
				time: durationTieredTime(2.1, 4.8, 49, 270),
				kilometers: kilometerTiers(0.46, 0.44, 0.41),
			},
			F: {
				time: durationTieredTime(3.2, 5.6, 58, 310),
				kilometers: kilometerTiers(0.49, 0.47, 0.44),
			},
		},
	},
	{
		id: "easy",
		name: "Easy",
		description: "Ohne Monatsbeitrag; für wenige Nutzungen pro Jahr.",
		baseCosts: { admissionFee: 60, monthly: { individual: 0 } },
		notes: ["Ohne Monatsbeitrag; Aufnahmegebühr separat ausgewiesen."],
		rates: {
			S: {
				time: shortyTime(0.5, 0.7, 2.4, 31, 170),
				kilometers: kilometerTiers(0.37, 0.35, 0.32),
			},
			A: {
				time: flatHourlyTime(3.5, 47, 235),
				kilometers: flatKilometers(0.58),
			},
			B: {
				time: flatHourlyTime(4.6, 58, 290),
				kilometers: flatKilometers(0.6),
			},
			C: {
				time: flatHourlyTime(5.8, 69, 345),
				kilometers: flatKilometers(0.63),
			},
			D: {
				time: flatHourlyTime(7.3, 87, 435),
				kilometers: flatKilometers(0.67),
			},
			F: {
				time: flatHourlyTime(8.2, 98, 490),
				kilometers: flatKilometers(0.71),
			},
		},
	},
];

function durationTieredTime(
	initialHourly: number,
	followingHourly: number,
	daily: number,
	weekly: number,
) {
	return {
		hourly: [
			{ fromHour: 0, toHour: 7, rate: initialHourly, label: "0-7 Uhr" },
			{ fromHour: 7, rate: followingHourly, label: "7-24 Uhr" },
		],
		daily,
		weekly,
	};
}

function flatHourlyTime(hourly: number, daily: number, weekly: number) {
	return {
		hourly: [{ fromHour: 0, rate: hourly, label: "0-24 Uhr" }],
		daily,
		weekly,
	};
}

function shortyTime(
	tenMinutes: number,
	nightHourly: number,
	dayHourly: number,
	daily: number,
	weekly: number,
) {
	return {
		tenMinutes,
		hourly: [
			{ fromHour: 0, toHour: 7, rate: nightHourly, label: "0-7 Uhr" },
			{ fromHour: 7, rate: dayHourly, label: "7-24 Uhr" },
		],
		daily,
		weekly,
	};
}

function shortyOnlyRates(
	time: ReturnType<typeof shortyTime>,
	kilometers: TieredKilometerRate[],
) {
	return {
		S: { time, kilometers },
		A: unavailableRates(),
		B: unavailableRates(),
		C: unavailableRates(),
		D: unavailableRates(),
		F: unavailableRates(),
	};
}

function unavailableRates() {
	return { time: { hourly: [] }, kilometers: [] };
}

function kilometerTiers(
	first: number,
	second: number,
	third: number,
): TieredKilometerRate[] {
	return [
		{ fromKm: 0, upToKm: 100, rate: first, label: "bis 100 km" },
		{ fromKm: 100, upToKm: 300, rate: second, label: "ab 101. km" },
		{
			fromKm: 300,
			rate: third,
			label: "ab 301. km",
			requiresStuttgartVehicle: true,
		},
	];
}

function flatKilometers(rate: number) {
	return [{ fromKm: 0, rate, label: "pro km" }];
}
