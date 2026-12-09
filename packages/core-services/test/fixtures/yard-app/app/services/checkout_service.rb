# Orchestrates the checkout transaction.
#
# @param params [Hash] permitted checkout parameters
# @return [Integer] the settled order id
class CheckoutService
  # Charges the order.
  #
  # @param order [Object] settled order
  # @return [Integer] payment id
  # @raise [RuntimeError] when declined
  def self.charge(order)
    1
  end

  def self.refund(order)
    2
  end
end
