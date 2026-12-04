import { useEffect, useId, useRef, useState } from 'react';
import { ImageUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { setDropzoneBeamActive } from '@/ui/motion';

interface VaultDropZoneProps {
  isProcessing: boolean;
  onFilesSelected: (files: FileList | File[]) => void;
  testId?: string;
  dropzoneId?: string;
  headline?: string;
  subline?: string;
}

/**
 * Calm, spacious drop zone supporting drag-and-drop, multi-select picker,
 * clipboard paste, and Enter/Space keyboard activation (FR-1, FR-3).
 */
export const VaultDropZone = ({
  isProcessing,
  onFilesSelected,
  testId = 'file-input',
  dropzoneId = 'dropzone',
  headline = 'Drop an image here, or browse',
  subline = 'JPG, PNG, WebP, or AVIF up to 10 MB · You can also paste',
}: VaultDropZoneProps) => {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const dropzoneRef = useRef<HTMLDivElement>(null);
  const beamRef = useRef<HTMLSpanElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  useEffect(() => {
    setDropzoneBeamActive(
      beamRef.current,
      dropzoneRef.current,
      isDraggingOver || isProcessing,
    );
  }, [isDraggingOver, isProcessing]);

  const openPicker = () => {
    inputRef.current?.click();
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDraggingOver) setIsDraggingOver(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (
      event.relatedTarget instanceof Node &&
      dropzoneRef.current?.contains(event.relatedTarget)
    ) {
      return;
    }
    setIsDraggingOver(false);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingOver(false);
    if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
      onFilesSelected(event.dataTransfer.files);
    }
  };

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files && event.target.files.length > 0) {
      onFilesSelected(event.target.files);
      event.target.value = '';
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPicker();
    }
  };

  return (
    <div
      id={dropzoneId}
      ref={dropzoneRef}
      data-dropzone
      role="button"
      tabIndex={0}
      aria-label="Drop images here, press Enter or Space to choose files, or paste from clipboard"
      onClick={openPicker}
      onKeyDown={handleKeyDown}
      onDragOver={handleDragOver}
      onDragEnter={handleDragOver}
      onDragLeave={handleDragLeave}
      onDragEnd={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        'group relative flex cursor-pointer flex-col items-center justify-center gap-4 overflow-hidden rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center transition-colors duration-150 outline-none sm:py-14',
        'hover:border-primary/60 hover:bg-accent/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40',
        isDraggingOver && 'border-solid border-primary bg-accent/60',
      )}
    >
      {/* Subtle Anime.js scan sweep when dragging or cleaning */}
      <span
        ref={beamRef}
        id="dropzone-beam"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-primary/70 opacity-0"
      />

      <input
        ref={inputRef}
        id={inputId}
        data-testid={testId}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        multiple
        className="sr-only"
        onClick={(e) => e.stopPropagation()}
        onChange={handleInputChange}
      />

      <div className="flex size-11 items-center justify-center rounded-full bg-muted text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary">
        <ImageUp className="size-5" aria-hidden="true" />
      </div>

      <div className="space-y-1.5">
        <p className="text-[15px] font-medium text-foreground">
          {headline.includes('browse') ? (
            <>
              {headline.replace('browse', '')}
              <span className="text-primary underline underline-offset-4">
                browse
              </span>
            </>
          ) : (
            headline
          )}
        </p>
        <p className="text-xs text-muted-foreground">{subline}</p>
      </div>
    </div>
  );
};
