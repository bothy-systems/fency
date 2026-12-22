// Check-in can be withdrawn. Only the first stage can grow its eligible
// field by registering additional entrants or checking them in.
import { drawGate } from '../../rules/src/progression.ts';
let total = 0;
let present = 0;
export function register() {
	if (total < 4) total++;
}
export function checkIn() {
	if (present < total) present++;
}
export function undoCheckIn() {
	if (present > 0) present--;
}
export function removeAbsent() {
	if (total > present) total--;
}
export const registrationAndQualificationStaySeparate = () => {
	const absent = total - present;
	const pools = drawGate('pools', 'ready', 'first', present, absent);
	const de = drawGate('de', 'ready', 'first', present, absent);
	const next = drawGate('de', 'ready', 'qualified', present, absent);
	return (
		pools === (total < 3 ? 'registration' : present < 3 ? 'check-in' : 'ready') &&
		de === (total < 2 ? 'registration' : present < 2 ? 'check-in' : 'ready') &&
		next === (present < 2 ? 'blocked' : 'ready')
	);
};
