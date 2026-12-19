import { FORMAT_PRESETS, type CompetitionStage } from '@fency/rules/competition';
import { TEAM_FORMAT_PRESETS } from '@fency/rules/team';
import { entryDefaults } from '@fency/rules/entry-defaults';

export function formatDefaults(context: Parameters<typeof entryDefaults>[0]) {
	return entryDefaults(context, context.team ? TEAM_FORMAT_PRESETS : FORMAT_PRESETS);
}
export function anyStageDrawn(stages: readonly CompetitionStage[]) {
	return stages.some((stage) => (stage.kind === 'pools' ? !!stage.drawn : !!stage.table));
}
