"""DM tabs are scoped per user: nobody opens or closes somebody else's tab.

Related: ``settings.DM_TABS_PER_USER`` and the leave-time tab cleanup in
``web/libs/datamanager/src/stores/Tabs/store.js``.
"""

from data_manager.models import View
from django.test import override_settings
from groups.models import UserGroup, UserGroupMember, UserGroupProject
from organizations.tests.factories import OrganizationFactory
from projects.models import ProjectMember
from projects.tests.factories import ProjectFactory
from rest_framework.test import APIClient, APITestCase
from users.tests.factories import UserFactory


def create_tab(user, project_id, order_seed=None):
    """Create a tab through the API so it gets the same fields the Data Manager relies on."""
    client = APIClient()
    client.force_authenticate(user)
    response = client.post(
        '/api/dm/views/',
        data={'project': project_id, 'data': {'title': f'tab of {user.pk}', 'marker': order_seed}},
        format='json',
    )
    assert response.status_code == 201, response.content
    return response.json()['id']


def list_tabs(user, project_id):
    client = APIClient()
    client.force_authenticate(user)
    response = client.get('/api/dm/views/', {'project': project_id})
    assert response.status_code == 200, response.content
    return {tab['id'] for tab in response.json()}


class TabsAccessTestMixin:
    @classmethod
    def setUpTestData(cls):
        cls.organization = OrganizationFactory()
        cls.project = ProjectFactory(organization=cls.organization, created_by=cls.organization.created_by)
        cls.first = UserFactory(active_organization=cls.organization, email='first@example.test')
        cls.second = UserFactory(active_organization=cls.organization, email='second@example.test')
        cls.group = UserGroup.objects.create(
            organization=cls.organization, name='Members', created_by=cls.organization.created_by
        )
        for user in (cls.first, cls.second):
            ProjectMember.objects.create(project=cls.project, user=user)
            UserGroupMember.objects.create(group=cls.group, user=user)
        UserGroupProject.objects.create(group=cls.group, project=cls.project)


@override_settings(DM_TABS_PER_USER=True)
class TestViewsAPIPerUser(TabsAccessTestMixin, APITestCase):
    def test_list_returns_only_own_tabs(self):
        first_tab = create_tab(self.first, self.project.id, 'first')
        create_tab(self.second, self.project.id, 'second')

        self.assertEqual(list_tabs(self.first, self.project.id), {first_tab})

    def test_unowned_tabs_stay_visible_to_everyone(self):
        shared = View.objects.create(project=self.project, user=None, data={'title': 'Shared'}, order=0)
        first_tab = create_tab(self.first, self.project.id, 'first')

        self.assertEqual(list_tabs(self.second, self.project.id), {shared.id})
        self.assertEqual(list_tabs(self.first, self.project.id), {shared.id, first_tab})

    def test_tabs_of_other_users_are_not_reachable_by_id(self):
        other_tab = create_tab(self.second, self.project.id, 'second')
        client = APIClient()
        client.force_authenticate(self.first)

        self.assertEqual(client.get(f'/api/dm/views/{other_tab}/').status_code, 404)
        self.assertEqual(client.delete(f'/api/dm/views/{other_tab}/').status_code, 404)

    def test_owner_can_close_own_tab(self):
        tab_id = create_tab(self.first, self.project.id, 'first')
        client = APIClient()
        client.force_authenticate(self.first)

        self.assertEqual(client.delete(f'/api/dm/views/{tab_id}/').status_code, 204)
        self.assertEqual(list_tabs(self.first, self.project.id), set())

    def test_new_tab_is_attributed_to_the_requesting_user(self):
        tab_id = create_tab(self.first, self.project.id, 'first')

        self.assertEqual(View.objects.get(pk=tab_id).user_id, self.first.pk)


@override_settings(DM_TABS_PER_USER=False)
class TestViewsAPISharedTabs(TabsAccessTestMixin, APITestCase):
    """With the flag off, the previous shared-tab behavior is kept."""

    def test_list_returns_tabs_of_the_whole_project(self):
        first_tab = create_tab(self.first, self.project.id, 'first')
        second_tab = create_tab(self.second, self.project.id, 'second')
        shared = View.objects.create(project=self.project, user=None, data={'title': 'Shared'}, order=-1)

        self.assertEqual(
            list_tabs(self.first, self.project.id),
            {first_tab, second_tab, shared.id},
        )

    def test_any_member_can_open_a_tab_of_another_user(self):
        other_tab = create_tab(self.second, self.project.id, 'second')
        client = APIClient()
        client.force_authenticate(self.first)

        self.assertEqual(client.get(f'/api/dm/views/{other_tab}/').status_code, 200)
