module Broker
  class External
    def fetch
      DhanHQ::Models::Trade.today
    end
  end
end
