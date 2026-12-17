// Static map of all non-English organizer catalogues for server-side rendering (apps/fency/events).
// Never import this module from browser code: CSR pages load only their active locale via loadLocale().
import type { Catalogue, ExtraLocale } from '@fency/i18n/i18n';
import es from './messages/es.json' with { type: 'json' };
import fr from './messages/fr.json' with { type: 'json' };
import it from './messages/it.json' with { type: 'json' };
import ja from './messages/ja.json' with { type: 'json' };
import de from './messages/de.json' with { type: 'json' };
import nl from './messages/nl.json' with { type: 'json' };
import hu from './messages/hu.json' with { type: 'json' };
import pt from './messages/pt.json' with { type: 'json' };
import zh from './messages/zh.json' with { type: 'json' };
import pl from './messages/pl.json' with { type: 'json' };
import ru from './messages/ru.json' with { type: 'json' };
import sv from './messages/sv.json' with { type: 'json' };
import da from './messages/da.json' with { type: 'json' };
import nb from './messages/nb.json' with { type: 'json' };
import bg from './messages/bg.json' with { type: 'json' };
import fi from './messages/fi.json' with { type: 'json' };
import tr from './messages/tr.json' with { type: 'json' };
import ar from './messages/ar.json' with { type: 'json' };
import ko from './messages/ko.json' with { type: 'json' };
import ro from './messages/ro.json' with { type: 'json' };
import el from './messages/el.json' with { type: 'json' };
import uk from './messages/uk.json' with { type: 'json' };

export const organizerExtraCatalogues: Record<ExtraLocale, Catalogue> = {
	es,
	fr,
	it,
	ja,
	de,
	nl,
	hu,
	pt,
	zh,
	pl,
	ru,
	sv,
	da,
	nb,
	bg,
	fi,
	tr,
	ar,
	ko,
	ro,
	el,
	uk
};
