"""Provider registry. Order matters only for log readability."""

from .breadth import BreadthProvider
from .consensus import ConsensusProvider
from .clevelandfed import ClevelandFedProvider
from .compute_curve import PolymarketComputeProvider
from .eia import EiaProvider
from .equities import YahooProvider
from .fred import FredProvider
from .futures import WtiSpreadProvider
from .kalshi import KalshiProvider
from .nyfed import NyFedAcmProvider, NyFedRatesProvider
from .ornn import OrnnProvider
from .polymarket import PolymarketProvider
from .sec_earnings import SecEarningsProvider
from .snapshots import OpenRouterProvider, VastProvider

PROVIDERS = {
    "fred": FredProvider,
    "eia": EiaProvider,
    "yahoo": YahooProvider,
    "nyfed": NyFedRatesProvider,
    "nyfed_acm": NyFedAcmProvider,
    "clevfed": ClevelandFedProvider,
    "computed_breadth": BreadthProvider,
    "computed_futures": WtiSpreadProvider,
    "computed_consensus": ConsensusProvider,
    "computed_sec": SecEarningsProvider,
    "ornn": OrnnProvider,
    "vast": VastProvider,
    "openrouter": OpenRouterProvider,
    "kalshi": KalshiProvider,
    "polymarket": PolymarketProvider,
    "polymarket_compute": PolymarketComputeProvider,
}

# which series keys each "computed" provider produces (others: series.provider == name)
COMPUTED_KEYS = {
    "computed_breadth": ["computed:SPX_PCT_ABOVE_50DMA", "computed:SPX_PCT_ABOVE_200DMA"],
    "computed_futures": ["computed:WTI_M1_M2"],
    "computed_consensus": ["computed:SPX_FWD_PE", "computed:SPX_FWD_EPS_GROWTH"],
    "computed_sec": ["computed:SPX_TTM_EARNINGS_GROWTH"],
}
