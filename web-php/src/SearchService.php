<?php
declare(strict_types=1);

final class SearchService
{
    private const VI_MAP = [
        'à'=>'a','á'=>'a','ạ'=>'a','ả'=>'a','ã'=>'a','â'=>'a','ầ'=>'a','ấ'=>'a','ậ'=>'a','ẩ'=>'a','ẫ'=>'a','ă'=>'a','ằ'=>'a','ắ'=>'a','ặ'=>'a','ẳ'=>'a','ẵ'=>'a',
        'è'=>'e','é'=>'e','ẹ'=>'e','ẻ'=>'e','ẽ'=>'e','ê'=>'e','ề'=>'e','ế'=>'e','ệ'=>'e','ể'=>'e','ễ'=>'e',
        'ì'=>'i','í'=>'i','ị'=>'i','ỉ'=>'i','ĩ'=>'i',
        'ò'=>'o','ó'=>'o','ọ'=>'o','ỏ'=>'o','õ'=>'o','ô'=>'o','ồ'=>'o','ố'=>'o','ộ'=>'o','ổ'=>'o','ỗ'=>'o','ơ'=>'o','ờ'=>'o','ớ'=>'o','ợ'=>'o','ở'=>'o','ỡ'=>'o',
        'ù'=>'u','ú'=>'u','ụ'=>'u','ủ'=>'u','ũ'=>'u','ư'=>'u','ừ'=>'u','ứ'=>'u','ự'=>'u','ử'=>'u','ữ'=>'u',
        'ỳ'=>'y','ý'=>'y','ỵ'=>'y','ỷ'=>'y','ỹ'=>'y',
        'đ'=>'d',
    ];

    public static function foldVietnamese(string $text): string
    {
        $lower = mb_strtolower($text, 'UTF-8');
        return strtr($lower, self::VI_MAP);
    }

    public static function matchesQuery(string $haystack, string $query): bool
    {
        $q = trim($query);
        if ($q === '') {
            return true;
        }
        $hLower = mb_strtolower($haystack, 'UTF-8');
        $qLower = mb_strtolower($q, 'UTF-8');
        if (self::containsWordOrPhrase($hLower, $qLower)) {
            return true;
        }
        return self::containsWordOrPhrase(self::foldVietnamese($haystack), self::foldVietnamese($q));
    }

    private static function containsWordOrPhrase(string $text, string $needle): bool
    {
        $escaped = preg_quote($needle, '/');
        // Prefer word-boundary match for short tokens (e.g. "An" should NOT match "Anh"!)
        if (mb_strlen($needle, 'UTF-8') <= 3 && !str_contains($needle, ' ')) {
            return preg_match('/(?<![\p{L}\p{N}_])' . $escaped . '(?![\p{L}\p{N}_])/u', $text) === 1;
        }
        return mb_strpos($text, $needle, 0, 'UTF-8') !== false;
    }

    public static function buildSnippetHtml(string $text, string $query, int $radius = 70): string
    {
        $clean = trim(preg_replace('/\s+/u', ' ', $text) ?? $text);
        if ($clean === '') {
            return '<em>(Chưa có lời chép)</em>';
        }
        $q = trim($query);
        if ($q === '') {
            $short = mb_strlen($clean, 'UTF-8') > 160 ? mb_substr($clean, 0, 160, 'UTF-8') . '…' : $clean;
            return htmlspecialchars($short, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        }

        $escapedQ = preg_quote($q, '/');
        $pattern = (mb_strlen($q, 'UTF-8') <= 3 && !str_contains($q, ' '))
            ? '/(?<![\p{L}\p{N}_])(' . $escapedQ . ')(?![\p{L}\p{N}_])/iu'
            : '/(' . $escapedQ . ')/iu';

        if (preg_match($pattern, $clean, $m, PREG_OFFSET_CAPTURE)) {
            $bytePos = (int)$m[0][1];
            $charPos = mb_strlen(substr($clean, 0, $bytePos), 'UTF-8');
            $start = max(0, $charPos - $radius);
            $slice = mb_substr($clean, $start, $radius * 2 + mb_strlen($q, 'UTF-8'), 'UTF-8');
            $prefix = $start > 0 ? '…' : '';
            $suffix = ($start + mb_strlen($slice, 'UTF-8')) < mb_strlen($clean, 'UTF-8') ? '…' : '';
            $safe = htmlspecialchars($slice, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
            $safeQ = preg_quote(htmlspecialchars($q, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'), '/');
            $hlPattern = (mb_strlen($q, 'UTF-8') <= 3 && !str_contains($q, ' '))
                ? '/(?<![\p{L}\p{N}_])(' . $safeQ . ')(?![\p{L}\p{N}_])/iu'
                : '/(' . $safeQ . ')/iu';
            $highlighted = preg_replace($hlPattern, '<mark>$1</mark>', $safe) ?? $safe;
            return $prefix . $highlighted . $suffix;
        }

        // Diacritic-insensitive fallback snippet
        $short = mb_strlen($clean, 'UTF-8') > 160 ? mb_substr($clean, 0, 160, 'UTF-8') . '…' : $clean;
        return htmlspecialchars($short, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }
}
