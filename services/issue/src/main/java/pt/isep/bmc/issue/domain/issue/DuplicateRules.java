package pt.isep.bmc.issue.domain.issue;

import java.text.Normalizer;
import java.time.Duration;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import pt.isep.bmc.issue.domain.report.ReportText;

/**
 * The rule set {@code duplicate-candidates-v1} (US-05): which issues may be
 * the same fault as another one, for an administrator to check. It decides
 * nothing, and similar words are no proof: two faults in one place can be
 * described alike, and one fault in two very different ways.
 *
 * <p>Another issue is a candidate when all of this holds:
 *
 * <ul>
 *   <li><b>Same place.</b> The same building and the same area. Another
 *       building is never compared, whatever its reports say.</li>
 *   <li><b>Close in time.</b> The two were created at most {@link #WINDOW}
 *       apart.</li>
 *   <li><b>Both open.</b> A resolved or cancelled issue has no response left
 *       to coordinate.</li>
 *   <li><b>Alike in words.</b> Their reports share at least
 *       {@value #MIN_SHARED_TERMS} terms, which are at least
 *       {@value #MIN_OVERLAP} of the terms of the shorter one.</li>
 * </ul>
 *
 * <p><b>Terms.</b> Words are read in lower case, without accents, with doubled
 * letters as one and without their endings ({@code drips}, {@code dripping}).
 * Words of one meaning are one term, in English and Portuguese alike
 * ({@code gate}, {@code door}, {@code portão}), and so is one thing written in
 * several ({@code casa de banho}). Small words, numbers and the
 * words of the area's own name do not count: two faults in the garage both
 * say "garage".
 *
 * <p>No AI and no network. The expected cases are in
 * {@code DuplicateRulesTest}, with a labelled set of synthetic pairs. A change
 * to the rules is a new version.
 */
public final class DuplicateRules {

    public static final String VERSION = "duplicate-candidates-v1";

    /** Longest time between two issues that may be the same fault. */
    public static final Duration WINDOW = Duration.ofDays(14);

    /** Most candidates shown for one issue, the closest matches first. */
    public static final int MAX_CANDIDATES = 5;

    static final int MIN_SHARED_TERMS = 2;
    static final double MIN_OVERLAP = 0.25;

    /** One thing written in several words, so that it does not count as several matches. */
    private static final Map<Pattern, String> PHRASES = Map.of(
            phrase("casas? de banho"), "bathroom",
            phrase("caixas? d[eo] correio"), "mailbox",
            phrase("(?:mail|letter|post) ?box(?:es)?"), "mailbox",
            phrase("storage rooms?|arrecada[cç][aã]o|arrecada[cç][oõ]es"), "storage");

    private static final Pattern WORD = Pattern.compile(
            PHRASES.keySet().stream().map(Pattern::pattern).collect(Collectors.joining("|")) + "|[\\p{L}\\p{M}]+",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final int MIN_WORD = 3;
    private static final int STEM_LENGTH = 5;

    /** Words of one meaning, one term per line: things first, then what is wrong with them. */
    private static final Map<String, String> MEANINGS = meanings(
            "door gate porta portao",
            "light lighting lamp bulb luz lampada iluminacao",
            "lift elevator elevador ascensor",
            "water agua",
            "ceiling teto tecto",
            "wall parede",
            "floor chao pavimento",
            "window janela",
            "glass vidro",
            "lock fechadura",
            "intercom doorbell intercomunicador campainha",
            "tap faucet torneira",
            "socket outlet tomada",
            "pipe cano tubo",
            "drain ralo",
            "sewage sewer esgoto",
            "toilet autoclismo sanita",
            "bathroom lavabo",
            "stairs escada",
            "rubbish garbage trash lixo",
            "bin container contentor",
            "remote comando",
            "leak drip fuga pinga goteja infiltracao verter",
            "smell stink cheiro odor",
            "noise noisy barulho ruido",
            "fan extractor ventilation ventilacao ventilador exaustor",
            "damp mould humidade bolor",
            "blocked clogged entupido",
            "stuck stop jammed parado preso encravado",
            "loose solto",
            "cracked rachado partido",
            "broken dark avariado fundido apagado escuras funciona working");

    /** Words that say nothing about the fault. Accents are already removed. */
    private static final Set<String> SMALL_WORDS = words(
            // English
            "the and for with that this these those there here from into onto over under near next behind between are "
                    + "was were been being has have had does did doing not all any some its it's his her our their your "
                    + "you they she him them who what when where which while than then too very just also still again "
                    + "about after before since until now today yesterday morning night day days week weeks can cannot "
                    + "could would should will may might must one two get gets got keep keeps when more most much many "
                    + "someone nobody anyone something nothing way side please",
            // Portuguese
            "que nao uma uns umas dos das nos nas por para com sem sob sobre entre ate desde quando onde como mas mais "
                    + "menos muito muita muitos muitas pouco esta estao este estes estas esse essa isto isso aquele "
                    + "aquela foi ser sao tem ter tenho temos ha hoje ontem manha tarde noite dia dias semana semanas "
                    + "meu minha seu sua nosso nossa ele ela eles elas alguem ninguem algum alguma nada tudo todo toda "
                    + "todos todas junto perto pelo pela aos agora ainda sempre vez vezes ver faz fica ficam favor",
            // The building itself
            "building apartment flat condominium predio apartamento apartamentos condominio andar piso level");

    private DuplicateRules() {
    }

    /**
     * The issues among {@code others} that may be the same fault as
     * {@code subject}, the closest match first, at most {@link #MAX_CANDIDATES}.
     */
    public static List<DuplicateCandidate> candidates(ComparableIssue subject, Collection<ComparableIssue> others) {
        return others.stream()
                .map(other -> compare(subject, other))
                .flatMap(Optional::stream)
                .sorted(Comparator.comparingDouble(DuplicateCandidate::overlap).reversed()
                        .thenComparing(DuplicateCandidate::apart)
                        .thenComparing(candidate -> candidate.issue().id().toString()))
                .limit(MAX_CANDIDATES)
                .toList();
    }

    static Optional<DuplicateCandidate> compare(ComparableIssue subject, ComparableIssue other) {
        Duration apart = Duration.between(subject.createdAt(), other.createdAt()).abs();
        if (subject.id().equals(other.id())
                || !subject.buildingId().equals(other.buildingId())
                || !subject.areaId().equals(other.areaId())
                || !subject.state().isOpen()
                || !other.state().isOpen()
                || apart.compareTo(WINDOW) > 0) {
            return Optional.empty();
        }
        Map<String, String> mine = terms(subject);
        Map<String, String> theirs = terms(other);
        List<String> shared = mine.entrySet().stream()
                .filter(term -> theirs.containsKey(term.getKey()))
                .map(Map.Entry::getValue)
                .toList();
        if (shared.size() < MIN_SHARED_TERMS) {
            return Optional.empty();
        }
        double overlap = (double) shared.size() / Math.min(mine.size(), theirs.size());
        if (overlap < MIN_OVERLAP) {
            return Optional.empty();
        }
        boolean sameCategory = subject.category().isPresent() && subject.category().equals(other.category());
        return Optional.of(new DuplicateCandidate(other, shared, apart, sameCategory, overlap));
    }

    /** Each term of the issue's reports, with the first word that was written for it, in order. */
    private static Map<String, String> terms(ComparableIssue issue) {
        Set<String> placeWords = new HashSet<>(read(issue.areaLabel()).keySet());
        Map<String, String> terms = new LinkedHashMap<>();
        for (ReportText report : issue.reports()) {
            read(report.value()).forEach(terms::putIfAbsent);
        }
        terms.keySet().removeAll(placeWords);
        return terms;
    }

    private static Map<String, String> read(String text) {
        Map<String, String> terms = new LinkedHashMap<>();
        Matcher word = WORD.matcher(text);
        while (word.find()) {
            String written = word.group().toLowerCase(Locale.ROOT);
            Optional<String> phrase = phraseOf(written);
            if (phrase.isPresent()) {
                terms.putIfAbsent(phrase.get(), written);
                continue;
            }
            String plain = fold(written);
            if (plain.length() >= MIN_WORD && !SMALL_WORDS.contains(plain)) {
                String stem = stem(plain);
                terms.putIfAbsent(MEANINGS.getOrDefault(stem, stem), written);
            }
        }
        return terms;
    }

    private static Pattern phrase(String words) {
        return Pattern.compile("(?<!\\p{L})(?:" + words + ")(?!\\p{L})", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    }

    private static Optional<String> phraseOf(String written) {
        return PHRASES.entrySet().stream()
                .filter(phrase -> phrase.getKey().matcher(written).matches())
                .map(Map.Entry::getValue)
                .findFirst();
    }

    /** Without accents. */
    private static String fold(String word) {
        return Normalizer.normalize(word, Normalizer.Form.NFD).replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT);
    }

    /**
     * A crude common form for the endings of English and Portuguese words:
     * {@code leaks}, {@code leaking} and {@code leaked} are {@code leak};
     * {@code avariado} and {@code avariada} are one. Two different words can
     * end up alike; the administrator sees which words matched.
     */
    private static String stem(String plain) {
        String word = plain.replaceAll("(.)\\1+", "$1");
        if (word.length() > 5 && word.endsWith("ing")) {
            word = word.substring(0, word.length() - 3);
        } else if (word.length() > 4 && word.endsWith("ed")) {
            word = word.substring(0, word.length() - 2);
        } else if (word.length() > 3 && word.endsWith("s")) {
            word = word.substring(0, word.length() - 1);
        }
        if (word.length() > STEM_LENGTH) {
            word = word.substring(0, STEM_LENGTH);
        }
        return word.length() > 3 && "aeiou".indexOf(word.charAt(word.length() - 1)) >= 0
                ? word.substring(0, word.length() - 1)
                : word;
    }

    private static Map<String, String> meanings(String... groups) {
        Map<String, String> meanings = new HashMap<>();
        for (String group : groups) {
            String[] words = group.split(" ");
            for (String word : words) {
                meanings.put(stem(word), words[0]);
            }
        }
        return Map.copyOf(meanings);
    }

    private static Set<String> words(String... lists) {
        Set<String> words = new HashSet<>();
        for (String list : lists) {
            words.addAll(List.of(list.split(" ")));
        }
        return Set.copyOf(words);
    }
}
