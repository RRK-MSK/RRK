import { Fragment } from "react";

function renderInlineFormatted(line: string) {
  const pattern = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  const parts = line.split(pattern).filter((part) => part.length > 0);

  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }

    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }

    return <Fragment key={index}>{part}</Fragment>;
  });
}

type FormattedTextProps = {
  text: string;
  className?: string;
};

export function FormattedText({ text, className }: FormattedTextProps) {
  const lines = text.split(/\r?\n/);

  return (
    <>
      {lines.map((line, index) => {
        if (!line.trim()) {
          return <br key={`line-${index}`} />;
        }

        return (
          <p key={`line-${index}`} className={className}>
            {renderInlineFormatted(line)}
          </p>
        );
      })}
    </>
  );
}