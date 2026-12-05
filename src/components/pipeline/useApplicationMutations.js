import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useToast } from '../toast/useToast'
import { APPLICATIONS_QUERY_KEY, createApplicationRequest, deleteApplicationRequest } from './applicationsApi'
import { PIPELINE_STATUSES } from './pipelineStatuses'

function labelOf(statusId) {
  return PIPELINE_STATUSES.find((status) => status.id === statusId)?.label ?? statusId
}

// Adding and deleting are not optimistic: they only touch the cache once the
// server has confirmed (an id is needed for a new card, and a delete can't be
// undone). Errors stay in the form or the dialog, where the user is looking.
export function useCreateApplication() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  return useMutation({
    mutationFn: (fields) => createApplicationRequest(fields),
    onSuccess: (created) => {
      // Newest first, like the list the server sends.
      queryClient.setQueryData(APPLICATIONS_QUERY_KEY, (list) => [created, ...(list ?? [])])
      showToast({ tone: 'success', message: `Added ${created.jobPosting.company} to ${labelOf(created.status)}.` })
    },
  })
}

export function useDeleteApplication() {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  return useMutation({
    mutationFn: (application) => deleteApplicationRequest(application.id),
    onSuccess: (_data, application) => {
      queryClient.setQueryData(APPLICATIONS_QUERY_KEY, (list) => (list ?? []).filter((a) => a.id !== application.id))
      showToast({ tone: 'success', message: `Deleted ${application.jobPosting.company}.` })
    },
  })
}
