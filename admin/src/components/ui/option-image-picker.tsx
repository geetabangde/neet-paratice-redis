"use client";

import { ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { checkImageFile, IMAGE_TYPES, imageUrl, uploadQuestionImage } from "@/lib/images-api";
import { extractImageToken, withOptionImage, withoutOptionImages } from "@/lib/rich-text";

interface OptionImagePickerProps {
  optionKey: string;
  value: string;
  onChange: (nextHtml: string) => void;
}

// Compact image attach/replace/remove control for an MCQ option.
// Stores the image inside the option's rich-text HTML (<img src="/api/images/<token>">).
export function OptionImagePicker({ optionKey, value, onChange }: OptionImagePickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string>();
  const token = extractImageToken(value);
  // The upload takes a while and the admin may go on typing in the option: the picture must be added to the text as it is
  // when the upload ends, not as it was when the file was chosen
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  async function pick(file: File | undefined) {
    if (!file) return;
    const problem = checkImageFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError(undefined);
    setUploading(true);
    const result = await uploadQuestionImage(file);
    setUploading(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    latest.current.onChange(withOptionImage(latest.current.value, result.data.token, `Option ${optionKey} image`));
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2.5">
      <input
        ref={inputRef}
        type="file"
        accept={IMAGE_TYPES.join(",")}
        aria-label={`Upload image for option ${optionKey}`}
        className="sr-only"
        onChange={(event) => {
          void pick(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {token ? (
        <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imageUrl(token)}
            alt={`Option ${optionKey} image preview`}
            className="h-10 w-14 rounded border border-slate-200 bg-white object-contain"
          />
          <span className="text-xs font-medium text-slate-600">Option {optionKey} image</span>
          <Button type="button" variant="outline" size="sm" disabled={uploading} onClick={() => inputRef.current?.click()}>
            {uploading ? "Uploading..." : "Replace"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={uploading}
            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
            onClick={() => {
              setError(undefined);
              onChange(withoutOptionImages(value));
            }}
          >
            Remove
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          leftIcon={<ImagePlus className="h-3.5 w-3.5" />}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? "Uploading..." : `Add Option ${optionKey} image`}
        </Button>
      )}

      {error ? (
        <p role="alert" className="text-xs font-medium text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
