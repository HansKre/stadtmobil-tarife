import { TARIFFS } from "./data";
import { durationHours, roundUpToHalfHour } from "./dates";
import type {
	CalculationResult,
	KilometerCostBreakdown,
	NormalizedTripInput,
	TariffCalculationResult,
	TariffDefinition,
	TimeCostBreakdown,
	TimePriceKind,
	TimeRates,
	TripInput,
	ValidationMessage,
} from "./types";

const HALF_HOUR = 0.5;
const DAY_HOURS = 24;
const WEEK_HOURS = 168;

export function calculateTariffs(input: TripInput): CalculationResult {
	const isShorty = input.vehicleClass === "S";
	const normalizedStart = isShorty
		? input.start
		: roundUpToHalfHour(input.start);
	const normalizedEnd = isShorty ? input.end : roundUpToHalfHour(input.end);
	const normalized: NormalizedTripInput = {
		...input,
		normalizedStart,
		normalizedEnd,
		durationHours: durationHours(normalizedStart, normalizedEnd),
	};
	const messages = validateInput(input, normalized);

	if (messages.some((message) => message.severity === "error")) {
		return { input: normalized, messages, results: [] };
	}

	const sorted = TARIFFS.filter(
		(tariff) => tariff.id !== "shorty" || normalized.vehicleClass === "S",
	)
		.map((tariff) => calculateTariff(tariff, normalized))
		.sort((left, right) => left.variableTotal - right.variableTotal)
		.map(
			(result, index) =>
				({
					...result,
					rank: index + 1,
					highlight: index === 0 ? "best" : "none",
				}) satisfies TariffCalculationResult,
		);

	return { input: normalized, messages, results: sorted };
}

function validateInput(
	input: TripInput,
	normalized: NormalizedTripInput,
): ValidationMessage[] {
	const messages: ValidationMessage[] = [];
	const isShorty = input.vehicleClass === "S";

	if (input.end <= input.start) {
		messages.push({
			severity: "error",
			message: "Das Buchungsende muss nach dem Buchungsbeginn liegen.",
		});
	}

	if (input.distanceKm < 0) {
		messages.push({
			severity: "error",
			message: "Die Entfernung muss mindestens 0 km betragen.",
		});
	}

	if (
		!isShorty &&
		normalized.durationHours > 0 &&
		normalized.durationHours < 1
	) {
		messages.push({
			severity: "error",
			message: "Die Mindestbuchungszeit beträgt 1 Stunde.",
		});
	}

	if (
		!isShorty &&
		(input.start.getTime() !== normalized.normalizedStart.getTime() ||
			input.end.getTime() !== normalized.normalizedEnd.getTime())
	) {
		messages.push({
			severity: "info",
			message:
				"Nicht-halbstündige Zeiten wurden automatisch auf die nächste halbe Stunde aufgerundet.",
		});
	}

	messages.push({
		severity: "info",
		message: isShorty
			? "Bei shortys gilt der 10-Minuten-Preis pro angefangene 10 Minuten; es erfolgt Bestabrechnung aus 10-Minuten-, Stunden-, 24h- und Wochentarif."
			: "Zeitkosten werden pro angefangene halbe Stunde berechnet; die günstigste Kombination aus Stunden-, 24h- und Wochentarif wird angesetzt.",
	});

	return messages;
}

function calculateTariff(
	tariff: TariffDefinition,
	input: NormalizedTripInput,
): TariffCalculationResult {
	const billedTariff = getBilledTariff(tariff, input);
	const rates = billedTariff.rates[input.vehicleClass];
	const timeCost = calculateTimeCost(
		input.normalizedStart,
		input.normalizedEnd,
		rates.time,
	);
	const kilometerCost = calculateKilometerCost(
		input.distanceKm,
		rates.kilometers,
		input.usageContext === "stuttgart",
	);
	const baseCostMonthly =
		tariff.baseCosts.monthly[input.customerType] ??
		tariff.baseCosts.monthly.individual ??
		null;
	const variableTotal = roundMoney(
		timeCost.total + timeCost.bookingFee + kilometerCost.total,
	);
	const notes = [
		...tariff.notes,
		...(tariff.baseCosts.monthly[input.customerType] === undefined &&
		input.customerType === "household"
			? [
					"Für Haushalt wird bei diesem Tarif kein eigener Monatsbeitrag ausgewiesen; angezeigt wird Einzelperson.",
				]
			: []),
		...(tariff.id !== billedTariff.id
			? [
					`Im Quernutzungspool werden die Fahrtkosten von ${billedTariff.name} verwendet.`,
				]
			: []),
		...(input.usageContext === "crossUse" &&
		billedTariff.notes.some((note) => note.includes("Langstrecken"))
			? [
					"Der Langstrecken-Tarif gilt nur für Fahrzeuge von stadtmobil carsharing AG, Stuttgart; bei Quernutzung läuft die vorherige km-Stufe weiter.",
				]
			: []),
	];

	return {
		tariff,
		billedTariff,
		isCrossUseSubstitution: tariff.id !== billedTariff.id,
		baseCostMonthly,
		timeCost,
		kilometerCost,
		variableTotal,
		totalWithBaseCosts: null,
		rank: 0,
		highlight: "none",
		notes,
	};
}

function getBilledTariff(tariff: TariffDefinition, input: NormalizedTripInput) {
	if (input.usageContext !== "crossUse" || !tariff.crossUseBillingTariffId) {
		return tariff;
	}

	return (
		TARIFFS.find(
			(candidate) => candidate.id === tariff.crossUseBillingTariffId,
		) ?? tariff
	);
}

function calculateTimeCost(
	start: Date,
	end: Date,
	rates: TimeRates,
): TimeCostBreakdown {
	const duration = durationHours(start, end);
	const durationMinutes = duration * 60;
	const candidates: Array<{
		kind: TimePriceKind;
		label: string;
		cost: number;
	}> = [];
	let hourlySegments: TimeCostBreakdown["segments"];

	if (rates.tenMinutes !== undefined) {
		const tenMinBlocks = Math.ceil(durationMinutes / 10 - 1e-9);
		const fullHours = Math.ceil(durationMinutes / 60 - 1e-9);
		const hourlyCost = calculateHourlySegments(start, fullHours, rates, 10);
		hourlySegments = hourlyCost.segments;

		candidates.push({
			kind: "tenMinutes",
			label: `${tenMinBlocks} × 10 Min.`,
			cost: roundMoney(tenMinBlocks * rates.tenMinutes),
		});
		candidates.push({
			kind: "hourly",
			label: "Stundenpreis nach Uhrzeit",
			cost: hourlyCost.total,
		});

		if (rates.daily !== undefined) {
			const dayCount = Math.ceil(duration / DAY_HOURS - 1e-9);
			candidates.push({
				kind: "daily",
				label: `${dayCount} × 24h-Preis`,
				cost: roundMoney(dayCount * rates.daily),
			});
		}

		if (rates.weekly !== undefined) {
			const weekCount = Math.ceil(duration / WEEK_HOURS - 1e-9);
			candidates.push({
				kind: "weekly",
				label: `${weekCount} × Wochentarif`,
				cost: roundMoney(weekCount * rates.weekly),
			});
		}

		if (rates.daily !== undefined) {
			candidates.push(
				findBestShortyPackageCombination(start, durationMinutes, rates),
			);
		}
	} else {
		const roundedDuration = Math.ceil(duration / HALF_HOUR - 1e-9) * HALF_HOUR;
		const hourlyCost = calculateHourlySegments(
			start,
			roundedDuration,
			rates,
			30,
		);
		hourlySegments = hourlyCost.segments;

		candidates.push({
			kind: "hourly",
			label: "Stundenpreis nach Uhrzeit",
			cost: hourlyCost.total,
		});

		if (rates.daily !== undefined) {
			const dayCount = Math.ceil(roundedDuration / DAY_HOURS - 1e-9);
			candidates.push({
				kind: "daily",
				label: `${dayCount} × 24h-Preis`,
				cost: roundMoney(dayCount * rates.daily),
			});
		}

		if (rates.weekly !== undefined) {
			const weekCount = Math.ceil(roundedDuration / WEEK_HOURS - 1e-9);
			candidates.push({
				kind: "weekly",
				label: `${weekCount} × Wochentarif`,
				cost: roundMoney(weekCount * rates.weekly),
			});
		}

		if (rates.daily !== undefined) {
			candidates.push(
				findBestPackageCombination(start, roundedDuration, rates),
			);
		}
	}

	const selected = [...candidates].sort(
		(left, right) => left.cost - right.cost,
	)[0];
	const bookingFee = rates.bookingFee ?? 0;

	return {
		selectedKind: selected.kind,
		segments: hourlySegments,
		selectedLabel: selected.label,
		candidateCosts: candidates.map((candidate) => ({
			...candidate,
			cost: roundMoney(candidate.cost),
		})),
		total: roundMoney(selected.cost),
		bookingFee,
	};
}

function calculateHourlySegments(
	start: Date,
	durationHoursValue: number,
	rates: TimeRates,
	stepMinutes = 30,
) {
	const totals = new Map<
		string,
		{ label: string; minutes: number; rate: number }
	>();
	const totalSteps = Math.round((durationHoursValue * 60) / stepMinutes);

	for (let step = 0; step < totalSteps; step += 1) {
		const slotStart = new Date(start.getTime() + step * stepMinutes * 60_000);
		const tier = findHourlyTier(slotStart, rates);
		if (!tier) {
			continue;
		}

		const key = `${tier.label}-${tier.rate}`;
		const current = totals.get(key) ?? {
			label: tier.label,
			minutes: 0,
			rate: tier.rate,
		};
		current.minutes += stepMinutes;
		totals.set(key, current);
	}

	const segments = [...totals.values()].map((segment) => {
		const hours = segment.minutes / 60;
		return {
			label: segment.label,
			hours,
			rate: segment.rate,
			cost: roundMoney(hours * segment.rate),
		};
	});

	return {
		segments,
		total: roundMoney(segments.reduce((sum, segment) => sum + segment.cost, 0)),
	};
}

function findHourlyTier(slotStart: Date, rates: TimeRates) {
	const hour = slotStart.getHours() + slotStart.getMinutes() / 60;
	return rates.hourly.find((tier) => {
		const tierEnd = tier.toHour ?? DAY_HOURS;
		return hour >= tier.fromHour && hour < tierEnd;
	});
}

function findBestPackageCombination(
	start: Date,
	duration: number,
	rates: TimeRates,
) {
	let best = {
		kind: "combined" as TimePriceKind,
		label: "Kombination aus Woche/24h/Stunden",
		cost: Number.POSITIVE_INFINITY,
	};
	const maxWeeks = Math.ceil(duration / WEEK_HOURS - 1e-9);

	for (let weeks = 0; weeks <= maxWeeks; weeks += 1) {
		const hoursAfterWeeks = Math.max(0, duration - weeks * WEEK_HOURS);
		const maxDays = Math.ceil(hoursAfterWeeks / DAY_HOURS - 1e-9);
		for (let days = 0; days <= maxDays; days += 1) {
			const remainingHours = Math.max(0, hoursAfterWeeks - days * DAY_HOURS);
			const remainderStart = new Date(
				start.getTime() +
					(weeks * WEEK_HOURS + days * DAY_HOURS) * 60 * 60 * 1000,
			);
			const hourlyRemainder = calculateHourlySegments(
				remainderStart,
				remainingHours,
				rates,
				30,
			).total;
			const cost = roundMoney(
				weeks * (rates.weekly ?? Number.POSITIVE_INFINITY) +
					days * (rates.daily ?? Number.POSITIVE_INFINITY) +
					hourlyRemainder,
			);

			if (cost < best.cost) {
				const parts = [
					weeks > 0 ? `${weeks} × Woche` : null,
					days > 0 ? `${days} × 24h` : null,
					remainingHours > 0
						? `${remainingHours.toLocaleString("de-DE")} h nach Stundenpreis`
						: null,
				].filter(Boolean);
				best = { ...best, label: parts.join(" + ") || "0 h", cost };
			}
		}
	}

	return best;
}

function findBestShortyPackageCombination(
	start: Date,
	durationMinutes: number,
	rates: TimeRates,
) {
	let best = {
		kind: "combined" as TimePriceKind,
		label: "Kombination aus Woche/24h/Stunden/10 Min.",
		cost: Number.POSITIVE_INFINITY,
	};
	const weekMinutes = WEEK_HOURS * 60;
	const dayMinutes = DAY_HOURS * 60;
	const tenMinuteRate = rates.tenMinutes ?? Number.POSITIVE_INFINITY;
	const maxWeeks = Math.ceil(durationMinutes / weekMinutes - 1e-9);

	for (let weeks = 0; weeks <= maxWeeks; weeks += 1) {
		const remAfterWeeks = Math.max(0, durationMinutes - weeks * weekMinutes);
		const maxDays = Math.ceil(remAfterWeeks / dayMinutes - 1e-9);
		for (let days = 0; days <= maxDays; days += 1) {
			const remAfterDays = Math.max(0, remAfterWeeks - days * dayMinutes);
			const remStart = new Date(
				start.getTime() + (weeks * weekMinutes + days * dayMinutes) * 60_000,
			);
			const baseCost =
				weeks * (rates.weekly ?? Number.POSITIVE_INFINITY) +
				days * (rates.daily ?? Number.POSITIVE_INFINITY);

			const remainderOptions: Array<{
				cost: number;
				parts: Array<string | null>;
			}> = [];

			if (remAfterDays <= 1e-9) {
				remainderOptions.push({ cost: 0, parts: [] });
			} else {
				const wholeHours = Math.floor(remAfterDays / 60 + 1e-9);
				const remTenMinBlocks = Math.ceil(
					Math.max(0, remAfterDays - wholeHours * 60) / 10 - 1e-9,
				);
				const wholeHoursCost =
					wholeHours > 0
						? calculateHourlySegments(remStart, wholeHours, rates, 10).total
						: 0;
				remainderOptions.push({
					cost: roundMoney(wholeHoursCost + remTenMinBlocks * tenMinuteRate),
					parts: [
						wholeHours > 0 ? `${wholeHours} h nach Stundenpreis` : null,
						remTenMinBlocks > 0 ? `${remTenMinBlocks} × 10 Min.` : null,
					],
				});

				const ceilHours = Math.ceil(remAfterDays / 60 - 1e-9);
				if (ceilHours > wholeHours) {
					remainderOptions.push({
						cost: calculateHourlySegments(remStart, ceilHours, rates, 10).total,
						parts: [`${ceilHours} h nach Stundenpreis`],
					});
				}
			}

			for (const option of remainderOptions) {
				const cost = roundMoney(baseCost + option.cost);
				if (cost < best.cost) {
					const parts = [
						weeks > 0 ? `${weeks} × Woche` : null,
						days > 0 ? `${days} × 24h` : null,
						...option.parts,
					].filter(Boolean);
					best = { ...best, label: parts.join(" + ") || "0 h", cost };
				}
			}
		}
	}

	return best;
}

function calculateKilometerCost(
	distanceKm: number,
	tiers: TariffDefinition["rates"]["A"]["kilometers"],
	isStuttgartVehicle: boolean,
): KilometerCostBreakdown {
	const usableTiers = tiers.filter(
		(tier) => isStuttgartVehicle || !tier.requiresStuttgartVehicle,
	);
	const segments = [];

	for (const [index, tier] of usableTiers.entries()) {
		const nextTier = usableTiers[index + 1];
		const upperBound = nextTier
			? (tier.upToKm ?? nextTier.fromKm)
			: Number.POSITIVE_INFINITY;
		const kilometers = Math.max(
			0,
			Math.min(distanceKm, upperBound) - tier.fromKm,
		);

		if (kilometers > 0) {
			segments.push({
				label: tier.label,
				kilometers,
				rate: tier.rate,
				cost: roundMoney(kilometers * tier.rate),
			});
		}
	}

	return {
		segments,
		total: roundMoney(segments.reduce((sum, segment) => sum + segment.cost, 0)),
	};
}

function roundMoney(value: number) {
	return Math.round((value + Number.EPSILON) * 100) / 100;
}
