import { PremiumCard } from '@/components/ui/DesignSystem';
import { ProjectStagePanel } from './ProjectStagePanel';
import { ProjectProgressPanel } from './ProjectProgressPanel';

export function ProjectExecutionPanel({ projectId }: { projectId: string }) {
    return (
        <div className="space-y-4">
            <PremiumCard className="p-4">
                <p className="text-base font-semibold text-[var(--text)]">Execution</p>
                <p className="mt-1 text-sm text-[var(--text-muted)]">Track stages and site updates.</p>
            </PremiumCard>
            <ProjectStagePanel projectId={projectId} />
            <ProjectProgressPanel projectId={projectId} />
        </div>
    );
}
