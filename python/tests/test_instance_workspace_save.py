from unittest.mock import AsyncMock, Mock

import pytest

from loxtep.workflows import WorkflowsApi, AsyncWorkflowsApi
from loxtep.projects import ProjectsApi, AsyncProjectsApi

INSTANCE = "28e817e8-5dc8-4f2e-ab8b-82683cd363fd"
FILES = {"workflow.json": {"workflow_id": "watch"}}


def test_selected_instance_is_used_for_save_and_reindex():
    http = Mock()
    http.post.return_value = {"data": {"success": True}}
    WorkflowsApi(http).save_workflow_bundle("project", FILES, instance_id=INSTANCE, dry_run=True)
    http.post.assert_called_with(
        f"/workflows/projects/project/workflow-bundle?instance_id={INSTANCE}",
        {"files": FILES, "dry_run": True},
    )
    ProjectsApi(http).reindex("project", instance_id=INSTANCE)
    http.post.assert_called_with("/workflows/projects/project/reindex", {"instance_id": INSTANCE})


@pytest.mark.asyncio
async def test_async_selected_instance_is_used_for_save_and_reindex():
    http = Mock()
    http.post = AsyncMock(return_value={"data": {"success": True}})
    await AsyncWorkflowsApi(http).save_workflow_bundle("project", FILES, instance_id=INSTANCE)
    http.post.assert_awaited_with(
        f"/workflows/projects/project/workflow-bundle?instance_id={INSTANCE}",
        {"files": FILES, "dry_run": False},
    )
    await AsyncProjectsApi(http).reindex("project", instance_id=INSTANCE)
    http.post.assert_awaited_with("/workflows/projects/project/reindex", {"instance_id": INSTANCE})
