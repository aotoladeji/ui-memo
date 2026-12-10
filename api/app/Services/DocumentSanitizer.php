<?php

namespace App\Services;

class DocumentSanitizer
{
    /** Basic safe rich-text sanitization for an internal editable document. */
    public static function html(string $html): string
    {
        if (trim($html) === '') return '';
        if (! class_exists(\DOMDocument::class)) {
            return strip_tags($html, '<p><br><strong><b><em><i><u><s><ul><ol><li><h1><h2><h3><h4><blockquote><pre><code><table><thead><tbody><tr><th><td><a><hr><sub><sup><span><div><font><img><svg><line><rect><ellipse><circle><path><polygon><polyline><text>');
        }

        $allowed = [
            'a', 'b', 'blockquote', 'br', 'circle', 'code', 'div', 'ellipse', 'em', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
            'hr', 'i', 'img', 'li', 'line', 'ol', 'p', 'path', 'polygon', 'polyline', 'pre', 'rect', 's', 'span',
            'strike', 'strong', 'sub', 'sup', 'svg', 'table', 'tbody', 'td', 'text', 'th', 'thead', 'tr', 'u', 'ul',
        ];
        $removeEntirely = ['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'link', 'meta', 'math', 'noscript', 'foreignObject'];

        $dom = new \DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $dom->loadHTML('<?xml encoding="UTF-8"><div id="__document_root">' . $html . '</div>');
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        $root = null;
        foreach ($dom->getElementsByTagName('div') as $div) {
            if ($div->getAttribute('id') === '__document_root') { $root = $div; break; }
        }
        if (! $root) return htmlspecialchars($html, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

        $xpath = new \DOMXPath($dom);
        foreach (iterator_to_array($xpath->query('//*[local-name()="script" or local-name()="style" or local-name()="iframe" or local-name()="object" or local-name()="embed" or local-name()="form" or local-name()="input" or local-name()="button" or local-name()="textarea" or local-name()="select" or local-name()="link" or local-name()="meta" or local-name()="math" or local-name()="noscript" or local-name()="foreignObject"]') ?: []) as $node) {
            $node->parentNode?->removeChild($node);
        }
        $comments = $xpath->query('//comment()') ?: [];
        foreach (iterator_to_array($comments) as $comment) $comment->parentNode?->removeChild($comment);

        foreach (iterator_to_array($xpath->query('//*') ?: []) as $node) {
            if (! $node instanceof \DOMElement) continue;
            $tag = strtolower($node->tagName);
            if ($tag === '__document_root') continue;

            if (! in_array($tag, $allowed, true)) {
                if (in_array($tag, $removeEntirely, true)) {
                    $node->parentNode?->removeChild($node);
                    continue;
                }
                // Unwrap unknown formatting containers while retaining their safe text/children.
                while ($node->firstChild) {
                    $node->parentNode?->insertBefore($node->firstChild, $node);
                }
                $node->parentNode?->removeChild($node);
                continue;
            }

            if ($node->hasAttributes()) {
                // PHP's HTML parser lowercases attribute names; restore SVG's case-sensitive viewBox.
                if ($tag === 'svg' && $node->hasAttribute('viewbox') && ! $node->hasAttribute('viewBox')) {
                    $node->setAttribute('viewBox', $node->getAttribute('viewbox'));
                    $node->removeAttribute('viewbox');
                }
                foreach (iterator_to_array($node->attributes ?? []) as $attribute) {
                    $name = strtolower($attribute->name);
                    $value = (string) $attribute->value;
                    if (str_starts_with($name, 'on') || in_array($name, ['srcdoc', 'formaction', 'xlink:href'], true)) {
                        $node->removeAttribute($attribute->name);
                        continue;
                    }

                    if (in_array($name, ['href', 'src'], true)) {
                        $trimmedValue = trim($value);
                        $lowerValue = strtolower($trimmedValue);
                        $scheme = strtolower((string) parse_url($trimmedValue, PHP_URL_SCHEME));
                        $safeDataImage = $name === 'src' && (bool) preg_match('/^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+\/=\s]+$/i', $trimmedValue);
                        if ($scheme === 'data') {
                            if (! $safeDataImage) $node->removeAttribute($attribute->name);
                        } elseif ($scheme && ! in_array($scheme, ['http', 'https', 'mailto', 'tel'], true)) {
                            $node->removeAttribute($attribute->name);
                        }
                        if (str_contains($lowerValue, 'javascript:')) $node->removeAttribute($attribute->name);
                        continue;
                    }

                    if ($name === 'style') {
                        $lower = strtolower($value);
                        if (str_contains($lower, 'javascript') || str_contains($lower, 'vbscript') || str_contains($lower, 'expression') || str_contains($lower, '-moz-binding')) {
                            $node->removeAttribute('style');
                        }
                        continue;
                    }
                }
            }

            if ($tag === 'a' && $node->getAttribute('target') === '_blank') {
                $node->setAttribute('rel', 'noopener noreferrer');
            }
        }

        $output = '';
        foreach ($root->childNodes as $child) $output .= $dom->saveHTML($child);
        return $output;
    }

    /** Normalize spreadsheet cells; plain strings remain backward compatible and formatted cells retain safe styles. */
    public static function sheet(string $content, int $maxRows = 500, int $maxColumns = 50): string
    {
        $decoded = json_decode($content, true);
        $rows = is_array($decoded['rows'] ?? null) ? $decoded['rows'] : (is_array($decoded) ? $decoded : []);
        $normalized = [];
        foreach (array_slice($rows, 0, $maxRows) as $row) {
            if (! is_array($row)) $row = [$row];
            $normalizedRow = [];
            foreach (array_slice(array_values($row), 0, $maxColumns) as $cell) {
                $normalizedRow[] = self::sheetCell($cell);
            }
            $normalized[] = $normalizedRow;
        }
        if ($normalized === []) $normalized = [[]];

        return json_encode(['rows' => $normalized], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }

    /** @return string|array<string,mixed> */
    private static function sheetCell(mixed $cell): string|array
    {
        if (! is_array($cell)) return is_scalar($cell) || $cell === null ? (string) $cell : json_encode($cell, JSON_UNESCAPED_UNICODE);

        $value = is_scalar($cell['value'] ?? $cell['text'] ?? null) || ($cell['value'] ?? null) === null
            ? (string) ($cell['value'] ?? $cell['text'] ?? '')
            : '';
        $formatted = [];

        foreach (['bold', 'italic', 'underline', 'strike', 'strikethrough'] as $key) {
            if (($cell[$key] ?? false) === true) $formatted[$key === 'strikethrough' ? 'strike' : $key] = true;
        }
        if (! empty($cell['fontFamily'] ?? $cell['font_family'] ?? null)) {
            $formatted['fontFamily'] = mb_substr((string) ($cell['fontFamily'] ?? $cell['font_family']), 0, 100);
        }
        $fontSize = (int) ($cell['fontSize'] ?? $cell['font_size'] ?? 0);
        if ($fontSize >= 6 && $fontSize <= 72) $formatted['fontSize'] = $fontSize;
        if ($color = self::cellColor($cell['color'] ?? null)) $formatted['color'] = $color;
        if ($background = self::cellColor($cell['background'] ?? $cell['backgroundColor'] ?? null)) $formatted['background'] = $background;
        if (in_array($cell['align'] ?? null, ['left', 'center', 'right'], true)) $formatted['align'] = $cell['align'];

        if ($formatted === []) return $value;
        return ['value' => $value] + $formatted;
    }

    private static function cellColor(mixed $value): ?string
    {
        if (! is_string($value)) return null;
        $value = trim($value);
        if (preg_match('/^#[0-9a-fA-F]{6}$/', $value)) return strtolower($value);
        if (preg_match('/^#[0-9a-fA-F]{3}$/', $value)) {
            return '#' . implode('', array_map(fn ($part) => str_repeat($part, 2), str_split(substr($value, 1))));
        }
        return null;
    }
}
