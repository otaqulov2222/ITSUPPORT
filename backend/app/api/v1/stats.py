from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_access_context
from app.db.session import get_db
from app.schemas.support import StatsOverviewOut
from app.services import stats as stats_service
from app.services.rbac import AccessContext

router = APIRouter(prefix="/stats", tags=["stats"])


@router.get("/overview", response_model=StatsOverviewOut)
async def overview(
    db: AsyncSession = Depends(get_db),
    access: AccessContext = Depends(get_access_context),
):
    return await stats_service.build_overview(db, access)
