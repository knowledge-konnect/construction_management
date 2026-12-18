export interface StageProgressInput {
    status?: string | null;
    completionPercentage?: number | string | null;
}

export interface StageProgress {
    /** 0-100, or null when the project has no countable stages. */
    percent: number | null;
    /** Stages counted towards progress (skipped stages are left out). */
    countedStages: number;
    completedStages: number;
    /** All stages, including skipped. */
    totalStages: number;
}

/**
 * Project progress from its stages: completed counts as 100%, skipped stages are left out, every other stage
 * contributes its own completion percentage. Same rule as computeStageProgress in server/src/projects/projectRules.ts,
 * which feeds the Projects list, so the list, Overview and Execution always agree.
 */
export function computeStageProgress(stages: ReadonlyArray<StageProgressInput>): StageProgress {
    let sum = 0;
    let counted = 0;
    let completed = 0;
    for (const stage of stages) {
        if (stage.status === 'skipped') continue;
        counted += 1;
        if (stage.status === 'completed') {
            completed += 1;
            sum += 100;
            continue;
        }
        const raw = Number(stage.completionPercentage ?? 0);
        sum += Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0;
    }
    return {
        percent: counted > 0 ? Math.round(sum / counted) : null,
        countedStages: counted,
        completedStages: completed,
        totalStages: stages.length,
    };
}
