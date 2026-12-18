import { describe, expect, it } from "vitest";

import { calculateTariffs } from "./calculator";
import type { TripInput } from "./types";

const baseInput: TripInput = {
	vehicleClass: "A",
	start: new Date(2026, 5, 15, 9, 0),
	end: new Date(2026, 5, 15, 11, 0),
	distanceKm: 20,
	usageContext: "stuttgart",
	customerType: "individual",
};

describe("calculateTariffs", () => {
	it("calculates and ranks all private tariffs", () => {
		const result = calculateTariffs(baseInput);

		expect(result.results).toHaveLength(3);
		expect(result.results.map((entry) => entry.rank)).toEqual([1, 2, 3]);
		expect(result.results[0]?.highlight).toBe("best");
		expect(result.results[1]?.highlight).toBe("none");
	});

	it("rounds non-half-hour times up before calculating", () => {
		const result = calculateTariffs({
			...baseInput,
			start: new Date(2026, 5, 15, 9, 10),
			end: new Date(2026, 5, 15, 11, 10),
		});

		expect(result.input.normalizedStart.getHours()).toBe(9);
		expect(result.input.normalizedStart.getMinutes()).toBe(30);
		expect(result.input.normalizedEnd.getHours()).toBe(11);
		expect(result.input.normalizedEnd.getMinutes()).toBe(30);
		expect(
			result.messages.some((message) =>
				message.message.includes("aufgerundet"),
			),
		).toBe(true);
	});

	it("rejects bookings shorter than one hour", () => {
		const result = calculateTariffs({
			...baseInput,
			start: new Date(2026, 5, 15, 9, 0),
			end: new Date(2026, 5, 15, 9, 30),
		});

		expect(result.results).toHaveLength(0);
		expect(
			result.messages.some((message) => message.severity === "error"),
		).toBe(true);
	});

	it("uses Basic Fahrtkosten for Classic in cross-use context", () => {
		const result = calculateTariffs({ ...baseInput, usageContext: "crossUse" });
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);

		expect(classic?.billedTariff.id).toBe("basic");
		expect(classic?.isCrossUseSubstitution).toBe(true);
		expect(classic?.notes.some((note) => note.includes("Basic"))).toBe(true);
	});

	it("does not add monthly base costs to the trip total", () => {
		const result = calculateTariffs(baseInput);

		expect(
			result.results.every((entry) => entry.totalWithBaseCosts === null),
		).toBe(true);
		expect(
			result.results.every((entry) => entry.baseCostMonthly !== undefined),
		).toBe(true);
	});

	it("uses actual clock time for hourly time costs", () => {
		const result = calculateTariffs({
			...baseInput,
			start: new Date(2026, 5, 15, 23, 0),
			end: new Date(2026, 5, 16, 7, 0),
			distanceKm: 0,
		});
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);

		expect(classic?.timeCost.segments).toEqual([
			expect.objectContaining({
				label: "7-24 Uhr",
				hours: 1,
				rate: 2.2,
				cost: 2.2,
			}),
			expect.objectContaining({
				label: "0-7 Uhr",
				hours: 7,
				rate: 0.4,
				cost: 2.8,
			}),
		]);
		expect(classic?.timeCost.total).toBe(5);
	});

	it("uses the 24h price when hourly pricing is more expensive", () => {
		const result = calculateTariffs({
			...baseInput,
			start: new Date(2026, 5, 15, 7, 0),
			end: new Date(2026, 5, 15, 23, 0),
			distanceKm: 0,
		});
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);

		expect(classic?.timeCost.selectedKind).toBe("daily");
		expect(classic?.timeCost.total).toBe(26);
	});

	it("caps multi-day bookings at the cheaper 24h price", () => {
		const result = calculateTariffs({
			...baseInput,
			vehicleClass: "B",
			start: new Date(2026, 5, 20, 6, 30),
			end: new Date(2026, 5, 21, 21, 0),
			distanceKm: 0,
		});
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);

		expect(classic?.timeCost.selectedKind).toBe("daily");
		expect(classic?.timeCost.selectedLabel).toBe("2 × 24h-Preis");
		expect(classic?.timeCost.total).toBe(60);
	});

	it("applies kilometer tiers", () => {
		const result = calculateTariffs({
			...baseInput,
			vehicleClass: "B",
			distanceKm: 150,
		});
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);

		expect(classic?.kilometerCost.segments).toEqual([
			expect.objectContaining({ kilometers: 100, rate: 0.35 }),
			expect.objectContaining({ kilometers: 50, rate: 0.33 }),
		]);
	});

	it("applies long-distance tier from 301 km in Stuttgart and continues tier 2 in cross-use", () => {
		const stuttgartResult = calculateTariffs({
			...baseInput,
			vehicleClass: "B",
			distanceKm: 400,
			usageContext: "stuttgart",
		});
		const classicStuttgart = stuttgartResult.results.find(
			(entry) => entry.tariff.id === "classic",
		);

		expect(classicStuttgart?.kilometerCost.segments).toEqual([
			expect.objectContaining({ kilometers: 100, rate: 0.35, cost: 35 }),
			expect.objectContaining({ kilometers: 200, rate: 0.33, cost: 66 }),
			expect.objectContaining({ kilometers: 100, rate: 0.3, cost: 30 }),
		]);
		expect(classicStuttgart?.kilometerCost.total).toBe(131);

		const crossUseResult = calculateTariffs({
			...baseInput,
			vehicleClass: "B",
			distanceKm: 400,
			usageContext: "crossUse",
		});
		const basicCrossUse = crossUseResult.results.find(
			(entry) => entry.tariff.id === "basic",
		);

		expect(basicCrossUse?.kilometerCost.segments).toEqual([
			expect.objectContaining({ kilometers: 100, rate: 0.39, cost: 39 }),
			expect.objectContaining({ kilometers: 300, rate: 0.37, cost: 111 }),
		]);
		expect(basicCrossUse?.kilometerCost.total).toBe(150);
	});

	it("uses the weekly tariff in Easy when cheaper than daily prices", () => {
		const result = calculateTariffs({
			...baseInput,
			vehicleClass: "A",
			start: new Date(2026, 5, 15, 9, 0),
			end: new Date(2026, 5, 21, 9, 0), // 6 days = 144 h
			distanceKm: 0,
		});
		const easy = result.results.find((entry) => entry.tariff.id === "easy");

		expect(easy?.timeCost.selectedKind).toBe("weekly");
		expect(easy?.timeCost.total).toBe(235);
	});

	it("calculates shorty class under 1 hour with 10-minute pricing and no booking fee", () => {
		const result = calculateTariffs({
			...baseInput,
			vehicleClass: "S",
			start: new Date(2026, 5, 15, 9, 0),
			end: new Date(2026, 5, 15, 9, 20),
			distanceKm: 10,
		});
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);
		const shorty = result.results.find((entry) => entry.tariff.id === "shorty");
		const basic = result.results.find((entry) => entry.tariff.id === "basic");
		const easy = result.results.find((entry) => entry.tariff.id === "easy");

		expect(result.results.map((entry) => entry.tariff.id)).toContain("shorty");
		expect(classic?.timeCost.selectedKind).toBe("tenMinutes");
		expect(classic?.timeCost.total).toBe(0.9);
		expect(classic?.timeCost.bookingFee).toBe(0);
		expect(shorty?.timeCost.selectedKind).toBe("tenMinutes");
		expect(shorty?.timeCost.total).toBe(1);
		expect(shorty?.timeCost.bookingFee).toBe(0);
		expect(basic?.timeCost.total).toBe(1);
		expect(easy?.timeCost.total).toBe(1);
		expect(shorty?.notes).toContain(
			"Fahrzeuge müssen in der shorty-Zone (Bediengebiet) zurückgestellt werden.",
		);
		expect(shorty?.notes).toContain(
			"Wechsel von Tarif Shorty in einen anderen stadtmobil-Tarif 30,00 €.",
		);
	});

	it("caps shorty 50-minute daytime trips at the cheaper 1-hour rate", () => {
		const result = calculateTariffs({
			...baseInput,
			vehicleClass: "S",
			start: new Date(2026, 5, 15, 9, 0),
			end: new Date(2026, 5, 15, 9, 50),
			distanceKm: 0,
		});
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);
		const shorty = result.results.find((entry) => entry.tariff.id === "shorty");
		const basic = result.results.find((entry) => entry.tariff.id === "basic");
		const easy = result.results.find((entry) => entry.tariff.id === "easy");

		expect(classic?.timeCost.selectedKind).toBe("hourly");
		expect(classic?.timeCost.total).toBe(2.2);
		expect(shorty?.timeCost.selectedKind).toBe("hourly");
		expect(shorty?.timeCost.total).toBe(2.4);
		expect(basic?.timeCost.total).toBe(2.4);
		expect(easy?.timeCost.total).toBe(2.4);
	});

	it("uses the cheaper night hourly rate for shorty 20-minute trips between 0 and 7", () => {
		const result = calculateTariffs({
			...baseInput,
			vehicleClass: "S",
			start: new Date(2026, 5, 15, 1, 0),
			end: new Date(2026, 5, 15, 1, 20),
			distanceKm: 0,
		});
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);
		const shorty = result.results.find((entry) => entry.tariff.id === "shorty");

		expect(classic?.timeCost.selectedKind).toBe("hourly");
		expect(classic?.timeCost.total).toBe(0.4);
		expect(shorty?.timeCost.selectedKind).toBe("hourly");
		expect(shorty?.timeCost.total).toBe(0.7);
	});

	it("combines hourly and 10-minute blocks for shorty best-case billing", () => {
		const result = calculateTariffs({
			...baseInput,
			vehicleClass: "S",
			start: new Date(2026, 5, 15, 9, 0),
			end: new Date(2026, 5, 15, 10, 20),
			distanceKm: 0,
		});
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);

		expect(classic?.timeCost.selectedKind).toBe("combined");
		expect(classic?.timeCost.selectedLabel).toBe(
			"1 h nach Stundenpreis + 2 × 10 Min.",
		);
		expect(classic?.timeCost.total).toBe(3.1);
	});

	it("allows shorty bookings longer than 24 hours with daily and weekly rates", () => {
		const thirtyHours = calculateTariffs({
			...baseInput,
			vehicleClass: "S",
			start: new Date(2026, 5, 15, 9, 0),
			end: new Date(2026, 5, 16, 15, 0),
			distanceKm: 0,
		});

		expect(
			thirtyHours.messages.some(
				(message) =>
					message.severity === "error" || message.severity === "warning",
			),
		).toBe(false);
		expect(thirtyHours.results.length).toBeGreaterThan(0);

		const sevenDays = calculateTariffs({
			...baseInput,
			vehicleClass: "S",
			start: new Date(2026, 5, 15, 9, 0),
			end: new Date(2026, 5, 22, 9, 0),
			distanceKm: 0,
		});
		const classicWeek = sevenDays.results.find(
			(entry) => entry.tariff.id === "classic",
		);
		const shortyWeek = sevenDays.results.find(
			(entry) => entry.tariff.id === "shorty",
		);

		expect(classicWeek?.timeCost.selectedKind).toBe("weekly");
		expect(classicWeek?.timeCost.total).toBe(155);
		expect(shortyWeek?.timeCost.selectedKind).toBe("weekly");
		expect(shortyWeek?.timeCost.total).toBe(170);
	});

	it("applies kilometer tiers for shorty class", () => {
		const result = calculateTariffs({
			...baseInput,
			vehicleClass: "S",
			distanceKm: 350,
		});
		const classic = result.results.find(
			(entry) => entry.tariff.id === "classic",
		);

		expect(classic?.kilometerCost.segments).toEqual([
			expect.objectContaining({ kilometers: 100, rate: 0.33, cost: 33 }),
			expect.objectContaining({ kilometers: 200, rate: 0.31, cost: 62 }),
			expect.objectContaining({ kilometers: 50, rate: 0.28, cost: 14 }),
		]);
		expect(classic?.kilometerCost.total).toBe(109);
	});
});
