interface BrandLogoProps {
    className?: string;
    variant?: 'full' | 'mark';
    size?: 'sm' | 'md' | 'lg';
    onDark?: boolean;
    src?: string;
    alt?: string;
}

const sizeConfig = {
    sm: {
        mark: 'h-8 w-8',
        text: 'text-xl',
        gap: 'gap-2',
    },
    md: {
        mark: 'h-10 w-10',
        text: 'text-[1.8rem]',
        gap: 'gap-3',
    },
    lg: {
        mark: 'h-12 w-12',
        text: 'text-[2.2rem]',
        gap: 'gap-3',
    },
} as const;

const fallbackLogoSrc = '/builderdocs-mark-transparent.svg';
// Below ~48px the window grid and document lines are simplified so they stay crisp.
const smallLogoSrc = '/builderdocs-mark-small.svg';

export default function BrandLogo({
    className = '',
    variant = 'full',
    size = 'md',
    onDark = false,
    src,
    alt = 'BuilderDocs logo',
}: BrandLogoProps) {
    const config = sizeConfig[size];
    const imageSource = src && src.trim() ? src : size === 'lg' ? fallbackLogoSrc : smallLogoSrc;

    const mark = (
        <img
            src={imageSource}
            alt={alt}
            className="h-full w-full object-contain"
            loading="eager"
            decoding="async"
            onError={(event) => {
                if (event.currentTarget.src !== window.location.origin + fallbackLogoSrc) {
                    event.currentTarget.src = fallbackLogoSrc;
                }
            }}
        />
    );

    if (variant === 'mark') {
        return (
            <div
                className={`inline-flex shrink-0 items-center justify-center ${config.mark} ${className}`}
                aria-label="BuilderDocs"
                title="BuilderDocs"
            >
                {mark}
            </div>
        );
    }

    return (
        <div className={`inline-flex min-w-0 items-center ${config.gap} ${className}`}>
            <div className={`shrink-0 self-center ${config.mark}`}>{mark}</div>
            <div
                className={`flex min-w-0 items-center whitespace-nowrap font-extrabold leading-none tracking-[-0.03em] ${config.text} ${onDark ? 'text-white' : 'text-[#1E2A32]'}`}
            >
                <span className="inline-block align-middle">Builder</span>
                <span className={`ml-0.5 inline-block align-middle ${onDark ? 'text-[#D9B877]' : 'text-[#8C6B38]'}`}>Docs</span>
            </div>
        </div>
    );
}
