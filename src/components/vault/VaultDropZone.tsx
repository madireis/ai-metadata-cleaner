import { useEffect, useId, useRef, useState } from 'react';
import { UploadCloud02 } from '@untitledui/icons';
import { Button } from '@/components/base/buttons/button';
import { FeaturedIcon } from '@/components/foundations/featured-icon/featured-icon';
import { setDropzoneBeamActive } from '@/ui/motion';
import { cx } from '@/utils/cx';

interface VaultDropZoneProps {
  isProcessing: boolean;
  onFilesSelected: (files: FileList | File[]) => void;
  testId?: string;
  dropzoneId?: string;
  actionText?: string;
  descriptionText?: string;
}

/**
 * Untitled UI FileUploadDropZone architecture enhanced with:
 * - Full keyboard activation (Enter / Space) per FR-3
 * - Anime.js scan-beam feedback during drag-over and worker processing
 */
export const VaultDropZone = ({
  isProcessing,
  onFilesSelected,
  testId = 'file-input',
  dropzoneId = 'dropzone',
  actionText = 'Click to upload',
  descriptionText = 'or drag and drop JPG, PNG, WebP, or AVIF',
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
      aria-label="Drop images here, press Enter or Space to select files, or paste from clipboard"
      onClick={openPicker}
      onKeyDown={handleKeyDown}
      onDragOver={handleDragOver}
      onDragEnter={handleDragOver}
      onDragLeave={handleDragLeave}
      onDragEnd={handleDragLeave}
      onDrop={handleDrop}
      className={cx(
        'relative flex cursor-pointer flex-col items-center gap-3 overflow-hidden rounded-xl bg-primary px-4 py-5 text-tertiary ring-1 ring-secondary transition duration-150 ease-linear outline-brand ring-inset focus-visible:outline-2 focus-visible:outline-offset-2 sm:px-6',
        'hover:bg-primary_hover hover:ring-brand',
        isDraggingOver && 'bg-brand-primary_alt ring-2 ring-brand',
      )}
    >
      {/* Kinetic corner brackets */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2 left-2 size-2.5 border-t-2 border-l-2 border-brand opacity-70"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-2 right-2 size-2.5 border-t-2 border-r-2 border-brand opacity-70"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-2 left-2 size-2.5 border-b-2 border-l-2 border-brand opacity-70"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-2 bottom-2 size-2.5 border-r-2 border-b-2 border-brand opacity-70"
      />

      {/* Anime.js scan-beam */}
      <span
        ref={beamRef}
        id="dropzone-beam"
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-brand-solid opacity-0"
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

      <FeaturedIcon
        icon={UploadCloud02}
        color="gray"
        theme="modern"
        size="md"
      />

      <div className="flex flex-col gap-1 text-center">
        <div className="flex flex-wrap items-center justify-center gap-1 text-sm text-secondary">
          <Button
            color="link-color"
            size="md"
            onClick={(e: React.MouseEvent) => {
              e.stopPropagation();
              openPicker();
            }}
          >
            {actionText}
          </Button>
          <span>{descriptionText}</span>
        </div>
        <p className="font-mono text-xs text-tertiary">
          Paste with <kbd className="rounded border border-secondary bg-secondary px-1 py-0.5 text-[11px]">Ctrl</kbd>+
          <kbd className="rounded border border-secondary bg-secondary px-1 py-0.5 text-[11px]">V</kbd> · Max 10 MB per file · Zero upload
        </p>
      </div>
    </div>
  );
};
