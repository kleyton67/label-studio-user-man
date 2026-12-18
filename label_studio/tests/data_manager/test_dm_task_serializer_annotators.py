"""FIT-1658: Data Manager annotators embed minimal user fields for each annotator."""

from data_manager.serializers import DataManagerTaskSerializer
from django.test import TestCase
from organizations.tests.factories import OrganizationFactory
from projects.tests.factories import ProjectFactory
from tasks.tests.factories import AnnotationFactory, TaskFactory


class TestDataManagerTaskSerializerAnnotators(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.organization = OrganizationFactory()
        cls.project = ProjectFactory(organization=cls.organization)
        cls.annotator = cls.project.created_by
        cls.task = TaskFactory(project=cls.project)
        AnnotationFactory(task=cls.task, completed_by=cls.annotator, result=[])

    def test_get_annotators_returns_user_payload(self):
        self.task.annotators = [self.annotator.id]
        result = DataManagerTaskSerializer(context={}).get_annotators(self.task)

        assert len(result) == 1
        entry = result[0]
        assert isinstance(entry, dict)
        assert entry['user_id'] == self.annotator.id
        assert entry['email'] == self.annotator.email
        assert entry['annotated'] is True
        assert 'username' in entry
        assert 'last_activity' in entry

    def test_get_updated_by_returns_user_payload(self):
        """The updater chip carries a profile too: an id-only chip cannot be resolved by the DM."""
        self.task.updated_by = self.annotator
        result = DataManagerTaskSerializer(context={}).get_updated_by(self.task)

        assert len(result) == 1
        entry = result[0]
        assert entry['user_id'] == self.annotator.id
        assert entry['email'] == self.annotator.email
        assert entry['first_name'] == self.annotator.first_name
        assert 'initials' in entry

    def test_get_updated_by_without_profile_keeps_the_id(self):
        self.task.updated_by_id = 999_999
        result = DataManagerTaskSerializer(context={}).get_updated_by(self.task)

        assert result == [{'user_id': 999_999}]

    def test_user_profiles_are_loaded_once_per_context(self):
        """One page shares the profile cache instead of querying per task."""
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        self.task.updated_by = self.annotator
        other = TaskFactory(project=self.project)
        other.updated_by = self.annotator
        context = {}
        serializer = DataManagerTaskSerializer(context=context)

        with CaptureQueriesContext(connection) as captured:
            serializer.get_updated_by(self.task)
            first_round = len(captured.captured_queries)
            serializer.get_annotators(self.task)
            serializer.get_updated_by(other)

        assert first_round > 0
        # every chip of the same user reuses the profile loaded by the first one
        assert len(captured.captured_queries) == first_round
        assert context['dm_user_profiles'].keys() == {self.annotator.id}
